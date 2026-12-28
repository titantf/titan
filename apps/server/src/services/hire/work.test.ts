// Player hire (#1758): the clock, and every way a job can end. Whatever ends
// it, the gems held are payout + fee + refund.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { type HireWait, hireSplit } from "@hype/contracts/hire-rules";
import {
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ServerLogModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { failOnCall } from "../market/testing/failpoint";
import { answerJob } from "./deal";
import { hireAdminJobs } from "./read";
import {
	askedDeal,
	type Deal,
	expectBalanced,
	gemPartsOf,
	gemsOf,
	jobOf,
	makeServer,
	openDeal,
	STAFF,
	setGemParts,
} from "./test-helpers";
import { endJob, staffEndJob, sweepHireJobs, tickJob } from "./work";

setDefaultTimeout(60_000);

const NOW = new Date();
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

/** The game server's report, `seconds` after the yes. */
const report = (
	{ job, serverId }: Deal,
	seconds: number,
	worked: number,
	stopped: HireWait | null = null
) => tickJob(job._id, serverId, { stopped, worked }, { now: at(seconds) });

/** Two sweeps, a minute apart: a due job is ended by the second one. */
async function endedBySweeps(seconds: number): Promise<number> {
	const first = await sweepHireJobs(at(seconds));
	const second = await sweepHireJobs(at(seconds + 60));
	return first.ended + second.ended;
}

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
});

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("the split", () => {
	test("payout + fee + refund is the price, for every minute, price and fee", () => {
		for (const feePercent of [0, 7, 10, 50]) {
			for (const pricePerMinute of [1, 3, 30, 499]) {
				for (const workedSeconds of [0, 59, 60, 61, 1799, 3600, 9999]) {
					const s = hireSplit({
						feePercent,
						minutes: 60,
						pricePerMinute,
						workedSeconds,
					});
					expect(s.paidGems + s.feeGems + s.refundedGems).toBe(
						60 * pricePerMinute
					);
					expect(
						Math.min(s.paidGems, s.feeGems, s.refundedGems)
					).toBeGreaterThanOrEqual(0);
				}
			}
		}
	});
});

describe("the clock", () => {
	test("a full job pays the target minus the fee", async () => {
		const deal = await openDeal({ now: NOW });
		const running = await report(deal, 1800, 1800);
		expect(running).toMatchObject({ status: "running", workedSeconds: 1800 });
		const done = await report(deal, 3600, 3600);
		expect(done).toMatchObject({
			endedWhy: "full",
			feeGems: 180,
			paidGems: 1620,
			refundedGems: 0,
			status: "done",
		});
		expect(await gemsOf(deal.target)).toBe(1620);
		expect(await gemsOf(deal.hirer)).toBe(200);
		await expectBalanced(deal.job._id);
		expect(await NotificationModel.countDocuments({ type: "hire.ended" })).toBe(
			2
		);
	});

	test("a report that comes twice, late or after the end changes nothing", async () => {
		const deal = await openDeal({ minutes: 5, now: NOW });
		await report(deal, 120, 120);
		await report(deal, 121, 120);
		expect((await report(deal, 122, 60)).workedSeconds).toBe(120);
		await Promise.all([report(deal, 300, 300), report(deal, 300, 300)]);
		expect((await report(deal, 400, 300)).status).toBe("done");
		expect(await gemsOf(deal.target)).toBe(135);
		await expectBalanced(deal.job._id);
	});

	test("never more time than has passed since the yes", async () => {
		const deal = await openDeal({ now: NOW });
		expect((await report(deal, 90, 3600)).workedSeconds).toBe(90);
	});

	test("another server cannot report on the job", async () => {
		const deal = await openDeal({ now: NOW });
		const stranger = await makeServer();
		const other = tickJob(
			deal.job._id,
			stranger,
			{ stopped: null, worked: 60 },
			{ now: at(60) }
		);
		await expect(other).rejects.toMatchObject({ code: "HIRE_NOT_FOUND" });
	});
});

// The two parts of a gem balance (#524): only one can leave as TF2 items.
describe("withdrawable gems", () => {
	test("pay for a job is spend-only, whatever the hirer paid with", async () => {
		const deal = await askedDeal({ now: NOW });
		await setGemParts(deal.hirer, 2000, 2000);
		await setGemParts(deal.target, 100, 40);
		await answerJob(deal.target.userId, deal.job._id, true, { now: NOW });
		await report(deal, 3600, 3600);
		expect(await gemPartsOf(deal.target)).toEqual([1720, 40]);
		await expectBalanced(deal.job._id);
	});

	test("a refund goes back to the part that paid", async () => {
		// 1,800 held: the 500 spend-only gems first, then 1,300 withdrawable.
		for (const [worked, left] of [
			[0, 2000],
			[660, 1670],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one job after the other
			const deal = await askedDeal({ now: NOW });
			await setGemParts(deal.hirer, 2000, 1500);
			await answerJob(deal.target.userId, deal.job._id, true, { now: NOW });
			expect(await gemPartsOf(deal.hirer)).toEqual([200, 200]);
			await endJob(deal.hirer.userId, deal.job._id, {
				now: at(worked),
				worked,
			});
			expect(await gemPartsOf(deal.hirer)).toEqual([left, 1500]);
			await expectBalanced(deal.job._id);
		}
	});
});

describe("a hirer who still owes gems", () => {
	test("the unused time pays it first; the target is paid in full", async () => {
		const deal = await openDeal({ now: NOW });
		await LedgerEntryModel.create({
			balanceAfter: 0,
			currency: "gems",
			delta: 0,
			meta: { owed: 1000 },
			reason: "exchange.card-refunded-owed",
			userId: deal.hirer.userId,
		});
		const told: number[] = [];
		await endJob(deal.hirer.userId, deal.job._id, {
			gems: (steamId, gems) => {
				if (steamId === deal.hirer.steamId) {
					told.push(gems);
				}
			},
			now: at(690),
			worked: 690,
		});
		// 1,470 of the 1,800 held come back, 1,000 of them pay.
		expect(await gemsOf(deal.hirer)).toBe(200 + 470);
		expect(told).toEqual([200 + 470]);
		expect(await gemsOf(deal.target)).toBe(297);
		await expectBalanced(deal.job._id);
		const notice = await NotificationModel.findOne({
			recipientId: deal.hirer.userId,
			type: "hire.ended",
		}).lean();
		expect(notice?.message).toEndWith(
			"1,470 gems came back to you. 1,000 gems of that paid what you still owed for a payment that was taken back."
		);
	});
});

describe("ending early", () => {
	for (const side of ["hirer", "target"] as const) {
		test(`the ${side} ends it: worked minutes paid, the rest back`, async () => {
			const deal = await openDeal({ now: NOW });
			await report(deal, 600, 600);
			const done = await endJob(deal[side].userId, deal.job._id, {
				now: at(690),
				worked: 690,
			});
			// 11 full minutes of 30 gems: 330, of which 33 fee.
			expect(done).toMatchObject({
				endedWhy: side,
				feeGems: 33,
				paidGems: 297,
				refundedGems: 1470,
			});
			expect(await gemsOf(deal.target)).toBe(297);
			expect(await gemsOf(deal.hirer)).toBe(200 + 1470);
			await expectBalanced(deal.job._id);
		});
	}

	test("both at once: it ends once", async () => {
		const deal = await openDeal({ now: NOW });
		await report(deal, 600, 600);
		const ends = await Promise.allSettled(
			[deal.hirer, deal.target].map(({ userId }) =>
				endJob(userId, deal.job._id, { now: at(610) })
			)
		);
		expect(ends.filter((e) => e.status === "fulfilled")).toHaveLength(1);
		await expectBalanced(deal.job._id);
	});

	test("before the first minute everything goes back, without a fee", async () => {
		const deal = await openDeal({ now: NOW });
		await endJob(deal.hirer.userId, deal.job._id, { now: at(59), worked: 59 });
		expect(await gemsOf(deal.hirer)).toBe(2000);
		expect(await expectBalanced(deal.job._id)).toMatchObject({ feeGems: 0 });
	});

	test("a stranger cannot end it; staff can, with a reason in the log", async () => {
		const deal = await openDeal({ now: NOW });
		const other = await openDeal({ now: NOW });
		await expect(
			endJob(other.hirer.userId, deal.job._id, { now: at(60) })
		).rejects.toMatchObject({ code: "HIRE_NOT_FOUND" });
		await report(deal, 120, 120);
		const id = String(deal.job._id);
		const done = await staffEndJob(STAFF, id, "Asked for help", at(130));
		expect(done).toMatchObject({ endedWhy: "staff", paidGems: 54 });
		await expectBalanced(deal.job._id);
		const logs = await ServerLogModel.find().lean();
		expect(JSON.stringify(logs)).toContain("Asked for help");
		const { items } = await hireAdminJobs({ tab: "ended" });
		expect(items.map((j) => j.id)).toEqual([id]);
	});
});

describe("when someone leaves", () => {
	test("back in time: the job goes on where it was", async () => {
		const deal = await openDeal({ now: NOW });
		await report(deal, 600, 600, "left");
		expect(await endedBySweeps(840)).toBe(0);
		const back = await report(deal, 899, 600);
		expect(back).toMatchObject({ status: "running", waitWhy: null });
		expect((await report(deal, 959, 660)).workedSeconds).toBe(660);
		await expectBalanced(deal.job._id);
	});

	for (const why of ["left", "team", "away"] as const) {
		test(`not back after 5 minutes (${why}): paid and refunded`, async () => {
			const deal = await openDeal({ now: NOW });
			await report(deal, 600, 600, why);
			expect(await endedBySweeps(890)).toBe(0);
			expect(await endedBySweeps(961)).toBe(1);
			expect(await expectBalanced(deal.job._id)).toMatchObject({
				endedWhy: "waited",
				paidGems: 270,
				refundedGems: 1500,
			});
			expect(await gemsOf(deal.hirer)).toBe(200 + 1500);
		});
	}

	test("a new reason to stand still does not start the 5 minutes again", async () => {
		const deal = await openDeal({ now: NOW });
		const first = await report(deal, 600, 600, "team");
		const second = await report(deal, 800, 600, "away");
		expect(second.waitUntil).toEqual(first.waitUntil);
	});

	test("a job that never starts goes back in full", async () => {
		const deal = await openDeal({ now: NOW });
		expect(await endedBySweeps(301)).toBe(1);
		expect(await gemsOf(deal.hirer)).toBe(2000);
		await expectBalanced(deal.job._id);
	});

	test("a job that cannot be ended does not keep back the gems of the next (#4032)", async () => {
		const deals = [await openDeal({ now: NOW }), await openDeal({ now: NOW })];
		const gems = async () =>
			(await Promise.all(deals.map(({ hirer }) => gemsOf(hirer)))).sort();
		expect(await sweepHireJobs(at(301))).toMatchObject({ ended: 0 });
		const armed = failOnCall(LedgerEntryModel, "insertMany");
		try {
			await expect(sweepHireJobs(at(361))).rejects.toThrow(
				"1 hire jobs could not be ended"
			);
		} finally {
			armed.restore();
		}
		expect(await gems()).toEqual([200, 2000]);
		expect(await sweepHireJobs(at(421))).toMatchObject({ ended: 1 });
		expect(await gems()).toEqual([2000, 2000]);
	});
});

describe("map change and crash", () => {
	test("a map change gives 15 minutes, also when somebody is slow to load", async () => {
		const deal = await openDeal({ now: NOW });
		await report(deal, 600, 600, "map");
		await report(deal, 640, 600, "left");
		expect(await endedBySweeps(1400)).toBe(0);
		expect((await report(deal, 1480, 600)).status).toBe("running");
		await expectBalanced(deal.job._id);
	});

	test("a crash: the silent job is paused, then ends after 15 minutes", async () => {
		const deal = await openDeal({ now: NOW });
		await report(deal, 600, 600);
		expect((await sweepHireJobs(at(660))).paused).toBe(0);
		expect((await sweepHireJobs(at(700))).paused).toBe(1);
		expect(await jobOf(deal.job._id)).toMatchObject({
			status: "waiting",
			waitWhy: "map",
		});
		expect(await endedBySweeps(1540)).toBe(0);
		expect(await endedBySweeps(1661)).toBe(1);
		expect(await expectBalanced(deal.job._id)).toMatchObject({
			paidGems: 270,
			refundedGems: 1500,
		});
	});

	test("the server is back before that: the job goes on", async () => {
		const deal = await openDeal({ now: NOW });
		await report(deal, 600, 600);
		await sweepHireJobs(at(700));
		expect(await report(deal, 900, 600)).toMatchObject({
			status: "running",
			workedSeconds: 600,
		});
		expect(await endedBySweeps(930)).toBe(0);
	});
});
