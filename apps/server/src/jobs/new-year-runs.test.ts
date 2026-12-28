// Daily and weekly jobs at the edges of New Year, with the server's clock moved
// (titantf/titan#3415 to #3418): down at midnight, two servers at once, a run that is
// still busy when the next period begins. Each day and week gets one run.
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setSystemTime,
	test,
} from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";
import type { Job } from "./types";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	ActivityModel,
	EventAnnouncementModel,
	JobRunModel,
	MarriageModel,
	mongoose,
	PostModel,
	ProfileModel,
} = await import("@hype/db");
await import("../services");
const { findJob, runJob } = await import("./index");
const { catchUpMissed } = await import("./catch-up");
const { defineJob } = await import("./types");
const { makeUser } = await import("../services/commerce/test-helpers");

const DAY_MS = 86_400_000;

const jobOf = (name: string) => {
	const job = findJob(name);
	if (!job) {
		throw new Error(`${name} is not registered`);
	}
	return job;
};

/** The row of a job whose run of `slot` went well. */
const doneFor = (name: string, slot: string) =>
	JobRunModel.updateOne(
		{ name },
		{
			$set: {
				lastFinishedAt: new Date(slot),
				lastSlot: new Date(slot),
				lastStatus: "ok",
				lastSuccessAt: new Date(slot),
				lockedUntil: new Date(slot),
			},
		},
		{ upsert: true }
	);

/** Two servers look for missed runs of `name` at `time`; how many ran. */
async function twoServersLook(name: string, time: string): Promise<number> {
	setSystemTime(new Date(time));
	const list = [jobOf(name)];
	const ran = await Promise.all([
		catchUpMissed(new Date(), list),
		catchUpMissed(new Date(), list),
	]);
	return ran.flat().length;
}

/** The scheduled tick of `slot` on two servers; how many ran. */
async function twoServersTick(name: string, slot: Date): Promise<number> {
	setSystemTime(new Date(slot.getTime() + 20));
	const job = jobOf(name);
	const runs = await Promise.all([
		runJob(job, "cron", { slot }),
		runJob(job, "cron", { slot }),
	]);
	for (const run of runs) {
		expect(run).not.toMatchObject({ status: "error" });
	}
	return runs.filter((run) => run.ran).length;
}

beforeAll(async () => {
	await resetTestDatabase();
	await JobRunModel.init();
}, 120_000);

beforeEach(async () => {
	await Promise.all([
		ActivityModel.deleteMany({}),
		EventAnnouncementModel.deleteMany({}),
		JobRunModel.deleteMany({}),
		MarriageModel.deleteMany({}),
		PostModel.deleteMany({}),
	]);
});

afterEach(() => {
	setSystemTime();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("a run that is still busy when the next period begins", () => {
	/** A Monday job; `during` happens while its first run is under way. */
	function mondayJob(during: (job: Job) => Promise<void>) {
		const slots: (string | undefined)[] = [];
		const job: Job = defineJob({
			catchUp: true,
			name: "test-monday",
			run: async (ctx) => {
				slots.push(ctx.slot?.toISOString());
				if (slots.length === 1) {
					await during(job);
				}
				return "ok";
			},
			schedule: "0 0 * * 1",
		});
		return { job, slots };
	}

	const MONDAY = new Date("2027-01-04T00:00:00.000Z");
	const look = (job: Job) => {
		setSystemTime(new Date("2027-01-04T00:05:00.000Z"));
		return catchUpMissed(new Date(), [job]);
	};

	test("the new week still gets its own run, once", async () => {
		const { job, slots } = mondayJob(async (busy) => {
			setSystemTime(new Date("2027-01-04T00:00:00.020Z"));
			// The tick of the new week finds the job busy.
			expect(await runJob(busy, "cron", { slot: MONDAY })).toEqual({
				ran: false,
				reason: "locked",
			});
			setSystemTime(new Date("2027-01-04T00:00:10.000Z"));
		});
		await doneFor(job.name, "2026-12-28T00:00:00.000Z");
		setSystemTime(new Date("2027-01-03T23:59:50.000Z"));
		await runJob(job, "manual");
		expect(await look(job)).toEqual([job.name]);
		expect(await look(job)).toEqual([]);
		expect(slots).toEqual([undefined, MONDAY.toISOString()]);
	});

	test("a tick a moment before its slot is not run a second time", async () => {
		const { job, slots } = mondayJob(() => Promise.resolve());
		await doneFor(job.name, "2026-12-28T00:00:00.000Z");
		setSystemTime(new Date("2027-01-03T23:59:59.900Z"));
		await runJob(job, "cron", { slot: MONDAY });
		expect(await look(job)).toEqual([]);
		expect(slots).toEqual([MONDAY.toISOString()]);
	});
});

describe("the daily safe and lottery lines", () => {
	const SAFE = "casino-safe-report";
	const LOTTERY = "casino-lottery-report";
	const lines = (type: string) => ActivityModel.countDocuments({ type });

	test("one a day from 28 December to 5 January, no lottery line on Sunday", async () => {
		const first = Date.parse("2026-12-28T00:00:00.000Z");
		for (let day = 0; day < 9; day += 1) {
			const slot = new Date(first + day * DAY_MS);
			// biome-ignore lint/performance/noAwaitInLoops: one day after the other
			expect(await twoServersTick(SAFE, slot)).toBe(1);
			expect(await twoServersTick(LOTTERY, slot)).toBe(1);
		}
		expect(await lines("casino.safe.report")).toBe(9);
		expect(await lines("casino.lottery.report")).toBe(8);
	});

	test("a server that was down at midnight on 1 January posts them later, once", async () => {
		const kinds = [
			[SAFE, "casino.safe.report"],
			[LOTTERY, "casino.lottery.report"],
		] as const;
		for (const [name, type] of kinds) {
			// biome-ignore lint/performance/noAwaitInLoops: one job after the other
			await doneFor(name, "2026-12-31T00:00:00.000Z");
			expect(await twoServersLook(name, "2027-01-01T03:00:00Z")).toBe(1);
			expect(await lines(type)).toBe(1);
			// Killed after it posted, before it was written down as done.
			await doneFor(name, "2026-12-31T00:00:00.000Z");
			expect(await twoServersLook(name, "2027-01-01T03:10:00Z")).toBe(1);
			expect(await lines(type)).toBe(1);
			const next = new Date("2027-01-02T00:00:00.000Z");
			expect(await twoServersTick(name, next)).toBe(1);
			expect(await lines(type)).toBe(2);
		}
	});
});

describe("wedding anniversaries", () => {
	const NAME = "wedding-anniversaries";

	const marry = async (since: string) => {
		const [source, target] = await Promise.all([makeUser(), makeUser()]);
		const steamIdOf = async (userId: typeof source) =>
			(await ProfileModel.findOne({ userId }).lean())?.steamId ?? "";
		await MarriageModel.create({
			since: new Date(since),
			sourceSteamId: await steamIdOf(source),
			sourceUserId: source,
			targetSteamId: await steamIdOf(target),
			targetUserId: target,
		});
		return source;
	};
	const yearsTold = async (authorId: Awaited<ReturnType<typeof marry>>) =>
		(await PostModel.find({ authorId, kind: "anniversary" }).lean()).map(
			(post) => (post.payload as { years?: number }).years
		);

	test("couples of 31 December and 1 January get their post after an outage, once", async () => {
		const oldYear = await marry("2023-12-31T20:00:00Z");
		const newYear = await marry("2024-01-01T20:00:00Z");
		await doneFor(NAME, "2026-12-30T00:07:00.000Z");
		// Back after midnight, before the run of 1 January: still 31 December's.
		expect(await twoServersLook(NAME, "2027-01-01T00:03:00Z")).toBe(1);
		expect(await yearsTold(oldYear)).toEqual([3]);
		expect(await yearsTold(newYear)).toEqual([]);
		// Down again at 00:07.
		expect(await twoServersLook(NAME, "2027-01-01T06:00:00Z")).toBe(1);
		expect(await twoServersLook(NAME, "2027-01-01T06:05:00Z")).toBe(0);
		expect(await yearsTold(oldYear)).toEqual([3]);
		expect(await yearsTold(newYear)).toEqual([3]);
	});
});

describe("today's events on Discord", () => {
	const NAME = "event-report-daily";
	const days = async () =>
		(await EventAnnouncementModel.find({ kind: "daily" }).lean())
			.map((row) => row.slot)
			.sort();

	test("the post of New Year's Day comes late after an outage, once", async () => {
		await doneFor(NAME, "2026-12-30T23:00:00.000Z");
		expect(await twoServersLook(NAME, "2027-01-01T02:00:00Z")).toBe(1);
		expect(await twoServersLook(NAME, "2027-01-01T02:05:00Z")).toBe(0);
		expect(await days()).toEqual(["2027-01-01"]);
	});

	test("a day that is over is left out, and the next one keeps its own time", async () => {
		await doneFor(NAME, "2026-12-30T23:00:00.000Z");
		// 2 January, 00:30 in Singapore.
		expect(await twoServersLook(NAME, "2027-01-01T16:30:00Z")).toBe(1);
		expect(await days()).toEqual([]);
		const next = new Date("2027-01-01T23:00:00.000Z");
		expect(await twoServersTick(NAME, next)).toBe(1);
		expect(await days()).toEqual(["2027-01-02"]);
	});
});
