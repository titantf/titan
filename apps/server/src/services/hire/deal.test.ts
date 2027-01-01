// Player hire (#1758): offers, asking, the yes that holds the gems, and who
// may not do it.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	BanModel,
	BlockModel,
	GamePresenceModel,
	HireJobModel,
	HireOfferModel,
	mongoose,
	ProfileModel,
	SessionModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { giveTestTradeBan } from "../commerce/testing/trade-standing";
import { answerJob, askForJob } from "./deal";
import { closeOffer, saveOffer } from "./offers";
import { hireBoard, myHire } from "./read";
import { saveHireSettings } from "./settings";
import {
	askedDeal,
	askInput,
	expectBalanced,
	gemsOf,
	jobOf,
	joinServer,
	makePlayer,
	makeServer,
	offerInput,
	offerOf,
	openDeal,
	STAFF,
} from "./test-helpers";
import { endJob } from "./work";

setDefaultTimeout(60_000);

const NOW = new Date();
const later = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const ctx = { now: NOW };

/** The error code a call is refused with ("" when it went through). */
async function refusal(call: Promise<unknown>): Promise<string> {
	try {
		await call;
		return "";
	} catch (error) {
		return (error as { code?: string }).code ?? String(error);
	}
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

describe("offers", () => {
	test("one per player: a new one replaces the old, and it can be taken down", async () => {
		const player = await makePlayer();
		const first = await saveOffer(player.userId, offerInput(), ctx);
		const second = await saveOffer(
			player.userId,
			offerInput({ kind: "hirer", note: "<b>Scout only</b>" }),
			ctx
		);
		// Who pays changed: that is another offer, with its own id.
		expect(String(second._id)).not.toBe(String(first._id));
		expect(second.kind).toBe("hirer");
		expect(second.note).toBe("Scout only");
		const third = await saveOffer(
			player.userId,
			offerInput({ kind: "hirer", pricePerMinute: 20 }),
			ctx
		);
		expect(String(third._id)).toBe(String(second._id));
		expect(await HireOfferModel.countDocuments({})).toBe(1);
		await closeOffer(player.userId, ctx);
		expect((await offerOf(player))?.active).toBe(false);
	});

	test("a change without a note keeps the note, an empty note clears it", async () => {
		const player = await makePlayer();
		const change = async (
			over: Parameters<typeof offerInput>[0]
		): Promise<string> =>
			(await saveOffer(player.userId, offerInput(over), ctx)).note;
		const note = "Любой класс, кроме шпиона".repeat(3);
		expect(await change({ note })).toBe(note);
		expect(await change({ note: undefined, pricePerMinute: 20 })).toBe(note);
		// Who pays changed in game: a new offer, the same note.
		expect(await change({ kind: "hirer", note: undefined })).toBe(note);
		expect(await change({ kind: "hirer", note: "" })).toBe("");
		// Taken down, then put up again in game: a note nobody sees does not come back.
		await change({ note });
		await closeOffer(player.userId, ctx);
		expect(await change({ note: undefined })).toBe("");
	});

	test("a new, a low level and a banned account cannot make one", async () => {
		const low = await makePlayer({ level: 1 });
		const fresh = await makePlayer({ days: 0 });
		const banned = await makePlayer();
		await BanModel.create({
			permanent: true,
			reason: "Test",
			steamId: banned.steamId,
			userId: banned.userId,
		});
		for (const player of [low, fresh, banned]) {
			// biome-ignore lint/performance/noAwaitInLoops: one player after the other
			const code = await refusal(saveOffer(player.userId, offerInput(), ctx));
			expect(code).toBe("HIRE_NOT_ALLOWED");
		}
	});

	test("a player with a trade ban cannot make one until it is over", async () => {
		const player = await makePlayer();
		await giveTestTradeBan(player.userId, player.steamId, {
			expiresAt: later(3600),
		});
		const save = (kind: "hirer" | "target", now: Date) =>
			refusal(saveOffer(player.userId, offerInput({ kind }), { now }));
		expect(await save("hirer", NOW)).toBe("HIRE_NOT_ALLOWED");
		expect(await save("target", NOW)).toBe("HIRE_NOT_ALLOWED");
		expect(await save("target", later(3601))).toBe("");
	});

	test("the board shows who is on the Idle server first and hides busy players", async () => {
		const serverId = await makeServer();
		const away = await makePlayer();
		const here = await makePlayer();
		await joinServer(here, serverId);
		await saveOffer(here.userId, offerInput(), ctx);
		await saveOffer(away.userId, offerInput(), ctx);
		const { target } = await openDeal();
		const { feePercent, offers } = await hireBoard(null);
		expect(feePercent).toBe(10);
		expect(offers.map((o) => [o.player.steamId, o.online])).toEqual([
			[here.steamId, true],
			[away.steamId, false],
		]);
		expect(offers.some((o) => o.player.steamId === target.steamId)).toBe(false);
	});
});

describe("asking", () => {
	test("moves no gems and shows up for both", async () => {
		const { hirer, job, target } = await askedDeal();
		expect(job.status).toBe("asked");
		expect(await gemsOf(hirer)).toBe(2000);
		for (const player of [hirer, target]) {
			// biome-ignore lint/performance/noAwaitInLoops: one player after the other
			const mine = await myHire(String(player.userId));
			expect(mine.asks.map((a) => a.id)).toEqual([String(job._id)]);
			expect(mine.job).toBeNull();
		}
		await expectBalanced(job._id);
	});

	test("the price and the fee must be the ones the player saw", async () => {
		const serverId = await makeServer();
		const hirer = await makePlayer({ gems: 5000 });
		const target = await makePlayer();
		await joinServer(target, serverId);
		const { _id } = await saveOffer(target.userId, offerInput(), ctx);
		const ask = (over: Parameters<typeof askInput>[1]) =>
			refusal(askForJob(hirer.userId, askInput(_id, over), ctx));
		expect(await ask({ pricePerMinute: 20 })).toBe("HIRE_OFFER_CHANGED");
		expect(await ask({ minutes: 121 })).toBe("HIRE_INVALID");
		await saveHireSettings(STAFF, { feePercent: 20, reason: "Test" });
		expect(await ask({})).toBe("HIRE_OFFER_CHANGED");
		expect(await ask({ feePercent: 20 })).toBe("");
	});

	test("an offer whose owner changed sides is not the one the player saw", async () => {
		const serverId = await makeServer();
		const viewer = await makePlayer({ gems: 5000 });
		const owner = await makePlayer({ gems: 5000 });
		await joinServer(owner, serverId);
		const seen = await saveOffer(
			owner.userId,
			offerInput({ kind: "hirer" }),
			ctx
		);
		const changed = await saveOffer(owner.userId, offerInput(), ctx);
		const ask = (id: typeof seen._id) =>
			refusal(askForJob(viewer.userId, askInput(id), ctx));
		expect(await ask(seen._id)).toBe("HIRE_NOT_FOUND");
		expect(await HireJobModel.countDocuments({})).toBe(0);
		expect(await ask(changed._id)).toBe("");
	});

	test("not with a trade ban on either side", async () => {
		const serverId = await makeServer();
		const banned = await makePlayer({ gems: 5000 });
		const fine = await makePlayer({ gems: 5000 });
		const target = await makePlayer();
		await joinServer(target, serverId);
		const { _id } = await saveOffer(target.userId, offerInput(), ctx);
		await giveTestTradeBan(banned.userId, banned.steamId);
		const ask = (userId: typeof fine.userId) =>
			refusal(askForJob(userId, askInput(_id), ctx));
		expect(await ask(banned.userId)).toBe("HIRE_NOT_ALLOWED");
		await giveTestTradeBan(target.userId, target.steamId);
		expect(await ask(fine.userId)).toBe("HIRE_NOT_ALLOWED");
	});

	test("not without the gems, not for yourself, not when they left", async () => {
		const serverId = await makeServer();
		const poor = await makePlayer({ gems: 1799 });
		const rich = await makePlayer({ gems: 1800 });
		const target = await makePlayer({ gems: 5000 });
		await joinServer(target, serverId);
		const { _id } = await saveOffer(target.userId, offerInput(), ctx);
		const ask = (userId: typeof poor.userId) =>
			refusal(askForJob(userId, askInput(_id), ctx));
		expect(await ask(poor.userId)).toBe("INSUFFICIENT_FUNDS");
		expect(await ask(target.userId)).toBe("HIRE_NOT_ALLOWED");
		await GamePresenceModel.updateMany({}, { $set: { endedAt: NOW } });
		expect(await ask(rich.userId)).toBe("HIRE_NOT_HERE");
	});

	test("only on the Idle server", async () => {
		const other = await makeServer(["trade"]);
		const hirer = await makePlayer({ gems: 5000 });
		const target = await makePlayer();
		await joinServer(target, other);
		const { _id } = await saveOffer(target.userId, offerInput(), ctx);
		expect(await refusal(askForJob(hirer.userId, askInput(_id), ctx))).toBe(
			"HIRE_NOT_HERE"
		);
	});

	test("no deals between blocked players or accounts of one person", async () => {
		const serverId = await makeServer();
		const target = await makePlayer();
		await joinServer(target, serverId);
		const { _id } = await saveOffer(target.userId, offerInput(), ctx);
		const [blocked, twin, neighbour, fine] = await Promise.all(
			Array.from({ length: 4 }, () => makePlayer({ gems: 5000 }))
		);
		if (!(blocked && twin && neighbour && fine)) {
			throw new Error("no players");
		}
		await BlockModel.create({
			blockedId: blocked.userId,
			blockerId: target.userId,
		});
		await SessionModel.collection.insertMany(
			[target, twin].map(({ userId }) => ({
				createdAt: NOW,
				expiresAt: later(3600),
				ipAddress: "203.0.113.7",
				token: String(userId),
				updatedAt: NOW,
				userId,
			}))
		);
		const ask = (userId: typeof target.userId, sameAddress = false) =>
			refusal(askForJob(userId, askInput(_id), { ...ctx, sameAddress }));
		expect(await ask(blocked.userId)).toBe("HIRE_NOT_ALLOWED");
		expect(await ask(twin.userId)).toBe("HIRE_NOT_ALLOWED");
		expect(await ask(neighbour.userId, true)).toBe("HIRE_NOT_ALLOWED");
		expect(await ask(fine.userId)).toBe("");
	});

	test("one question at a time; one that ran out does not count", async () => {
		const { hirer, job, serverId } = await askedDeal({ now: NOW });
		const second = await makePlayer();
		await joinServer(second, serverId);
		const { _id } = await saveOffer(second.userId, offerInput(), ctx);
		const ask = (now: Date) =>
			refusal(askForJob(hirer.userId, askInput(_id), { now }));
		expect(await ask(later(60))).toBe("HIRE_BUSY");
		expect(await ask(later(121))).toBe("");
		expect((await jobOf(job._id)).status).toBe("expired");
	});

	test("a question can be taken back", async () => {
		const { hirer, job } = await askedDeal();
		const gone = await endJob(hirer.userId, job._id, ctx);
		expect(gone.status).toBe("expired");
		expect(await gemsOf(hirer)).toBe(2000);
	});
});

describe("the answer", () => {
	test("yes holds the whole price", async () => {
		const { hirer, job, target } = await openDeal();
		expect(job).toMatchObject({
			heldGems: 1800,
			open: true,
			status: "waiting",
			waitWhy: "start",
		});
		expect(await gemsOf(hirer)).toBe(200);
		expect(await gemsOf(target)).toBe(0);
		await expectBalanced(job._id);
	});

	test("no takes nothing", async () => {
		const { hirer, job, target } = await askedDeal();
		const done = await answerJob(target.userId, job._id, false, ctx);
		expect(done.status).toBe("declined");
		expect(await gemsOf(hirer)).toBe(2000);
		await expectBalanced(job._id);
	});

	test("two yeses at once take the gems once", async () => {
		const { hirer, job, target } = await askedDeal({ gems: 4000 });
		const codes = await Promise.all(
			Array.from({ length: 4 }, () =>
				refusal(answerJob(target.userId, job._id, true, ctx))
			)
		);
		expect(codes.filter((c) => c === "")).toHaveLength(1);
		expect(new Set(codes)).toEqual(new Set(["", "HIRE_WRONG_STATE"]));
		expect(await gemsOf(hirer)).toBe(2200);
		await expectBalanced(job._id);
	});

	test("too late, or from the one who asked: refused", async () => {
		const { hirer, job, target } = await askedDeal({ now: NOW });
		expect(await refusal(answerJob(hirer.userId, job._id, true, ctx))).toBe(
			"HIRE_NOT_FOUND"
		);
		expect(
			await refusal(
				answerJob(target.userId, job._id, true, { now: later(121) })
			)
		).toBe("HIRE_WRONG_STATE");
	});

	test("the gems were spent meanwhile: no job, nothing taken", async () => {
		const { hirer, job, target } = await askedDeal();
		await ProfileModel.updateOne(
			{ userId: hirer.userId },
			{ $set: { gems: 100 } }
		);
		expect(await refusal(answerJob(target.userId, job._id, true, ctx))).toBe(
			"INSUFFICIENT_FUNDS"
		);
		expect((await jobOf(job._id)).status).toBe("asked");
		expect(await gemsOf(hirer)).toBe(100);
		await expectBalanced(job._id);
	});

	test("a trade ban since the question: no job, nothing taken", async () => {
		const { hirer, job, target } = await askedDeal();
		await giveTestTradeBan(hirer.userId, hirer.steamId);
		expect(await refusal(answerJob(target.userId, job._id, true, ctx))).toBe(
			"HIRE_NOT_ALLOWED"
		);
		expect(await gemsOf(hirer)).toBe(2000);
		await expectBalanced(job._id);
	});

	test("a busy player gets no second job, and their other questions close", async () => {
		const { hirer, job, serverId, target } = await askedDeal({ gems: 9000 });
		const rival = await makePlayer({ gems: 9000 });
		const offer = await offerOf(target);
		const other = await askForJob(
			rival.userId,
			askInput(String(offer?._id)),
			ctx
		);
		await answerJob(target.userId, job._id, true, ctx);
		expect((await jobOf(other._id)).status).toBe("expired");

		const free = await makePlayer();
		await joinServer(free, serverId);
		const second = await saveOffer(free.userId, offerInput(), ctx);
		expect(
			await refusal(askForJob(hirer.userId, askInput(second._id), ctx))
		).toBe("HIRE_BUSY");
		expect(await HireJobModel.countDocuments({ open: true })).toBe(1);
	});
});
