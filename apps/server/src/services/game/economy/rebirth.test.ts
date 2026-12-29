// Rebirth in game (#777): the shown level next to the lifetime one in the hot
// values of an XP grant, the push to the player's game server after a website
// rebirth, and the in-game `economy.rebirth` confirm. The profile section
// itself is in ../core/rebirth-xp.test.ts.
import { describe, expect, test } from "bun:test";

import {
	GamePlayerPushModel,
	InventoryItemModel,
	mongoose,
	PostModel,
	ProfileModel,
} from "@hype/db";
import type { BatchResponse } from "@hype/game-contract";

import { calculateLevel, xpForLevel } from "../../core/level";
import { shownLevel } from "../../core/shown-level";
import { confirmRebirth } from "../../rebirth/rebirth";
import type { SimServer } from "../testing/sim";
import {
	A,
	B,
	joined,
	profileOf,
	seedChests,
	setupEconomyTests,
	simServer,
} from "./economy.fixtures";

setupEconomyTests();

/** The XP of level 150, what rebirth 1 needs and uses. */
const SPENT = 2_525_000;

async function makePlayer(score: number, rebirths = 0) {
	const userId = new mongoose.Types.ObjectId();
	await ProfileModel.create({
		name: "Alice",
		...(rebirths > 0
			? { rebirth: { at: new Date(), count: rebirths, spentXp: SPENT } }
			: {}),
		score,
		steamId: A,
		userId,
	});
	return userId;
}

interface RevsAnswer {
	hot?: Record<string, Record<string, string>>;
	notices?: BatchResponse["notices"];
	revs: Record<string, Record<string, string>>;
}

const revsOf = (sim: SimServer, steamIds: string[]) =>
	sim.revs(steamIds) as Promise<RevsAnswer>;

const chestsOf = async (userId: mongoose.Types.ObjectId) => {
	const rows = await InventoryItemModel.find({ userId }).lean<
		{ quantity?: number }[]
	>();
	return rows.reduce((sum, r) => sum + (r.quantity ?? 1), 0);
};

/** Shown level 151 with 35 000 XP into it: rebirth 1 leaves level 25. */
const READY = SPENT + 35_000;

const REBORN_HOT = {
	"profile.level": "25",
	"profile.levelProgress": "0.5",
	"profile.rebirth.boost": "1.5",
	"profile.rebirth.boostPct": "150",
	"profile.rebirth.chestLuckPct": "0",
	"profile.rebirth.count": "1",
	"profile.rebirth.creditPct": "0",
	"profile.rebirth.lifetimeLevel": "151",
	"profile.rebirth.nextLevel": "225",
	"profile.rebirth.spentXp": String(SPENT),
	"profile.score": String(READY),
};

const REBORN_NOTICE = {
	chests: 1,
	count: 1,
	fromLevel: 151,
	level: 25,
	multiplierPct: 150,
};

describe("hot values of an XP grant", () => {
	const grantHot = async () => {
		const sim = await simServer();
		await joined(sim, A);
		sim.counter(A, "xp:kill", 30_000);
		sim.flushCounters(A);
		const { responses } = await sim.flush();
		return responses.find((r) => r.body?.hot[A])?.body?.hot[A];
	};

	test("after a rebirth: the shown level, the lifetime level apart", async () => {
		await makePlayer(READY, 1);
		const hot = await grantHot();
		const p = await profileOf(A);
		const score = p?.score ?? 0;
		expect(score).toBeGreaterThan(READY);
		expect(hot).toMatchObject({
			"profile.level": String(shownLevel(p).level),
			"profile.rebirth.lifetimeLevel": String(calculateLevel(score)),
			"profile.score": String(score),
		});
		expect(hot?.["profile.level"]).toBe("25");
		expect(hot?.["profile.rebirth.lifetimeLevel"]).toBe("151");
	});

	test("no rebirth: the shown level is the lifetime level", async () => {
		await makePlayer(45_000);
		const hot = await grantHot();
		const level = String(calculateLevel((await profileOf(A))?.score ?? 0));
		expect(hot?.["profile.level"]).toBe(level);
		expect(hot?.["profile.rebirth.lifetimeLevel"]).toBe(level);
	});
});

describe("the activity feed (#755)", () => {
	const postsOf = (userId: mongoose.Types.ObjectId) =>
		PostModel.find({ authorId: userId, kind: "rebirth" }).lean();

	test("a rebirth writes one post", async () => {
		await seedChests();
		const userId = await makePlayer(READY);
		await confirmRebirth(String(userId), 0);
		const posts = await postsOf(userId);
		expect(posts).toHaveLength(1);
		expect(posts[0]?.payload).toEqual({
			boost: 1.5,
			chests: 1,
			from: 0,
			to: 1,
		});
	});

	test("a rebirth from before is not posted, a refused one neither", async () => {
		const userId = await makePlayer(READY, 1);
		await expect(confirmRebirth(String(userId), 1)).rejects.toThrow();
		expect(await postsOf(userId)).toHaveLength(0);
	});
});

describe("a website rebirth reaches the game server the player is on", () => {
	test("the next revs answer carries the new values and the notice, once", async () => {
		await seedChests();
		const userId = await makePlayer(READY);
		const sim = await simServer();
		const other = await simServer();
		await joined(sim, A);
		await joined(other, B);
		await confirmRebirth(String(userId), 0);

		// Another server never gets it, even if it asks for the player.
		const elsewhere = await revsOf(other, [A, B]);
		expect(elsewhere.hot).toBeUndefined();
		expect(elsewhere.notices).toBeUndefined();

		const first = await revsOf(sim, [A]);
		expect(first.hot?.[A]).toEqual(REBORN_HOT);
		expect(first.notices).toHaveLength(1);
		const notice = first.notices?.[0];
		expect(notice).toMatchObject({
			data: REBORN_NOTICE,
			kind: "economy.rebirth",
			steamId: A,
		});
		expect(notice?.eventId).toStartWith("site:");

		const second = await revsOf(sim, [A]);
		expect(second.hot).toBeUndefined();
		expect(second.notices).toBeUndefined();
		const row = await GamePlayerPushModel.findOne({ steamId: A }).lean();
		expect(String(row?.claimedBy)).toBe(sim.serverId);
	});

	test("nothing is queued for a player who is not on a server", async () => {
		await seedChests();
		const userId = await makePlayer(READY);
		const { rebirth } = await confirmRebirth(String(userId), 0);
		expect(rebirth.to).toBe(1);
		expect(await GamePlayerPushModel.countDocuments({})).toBe(0);
	});

	test("a refused rebirth pushes nothing", async () => {
		const userId = await makePlayer(SPENT - 1);
		const sim = await simServer();
		await joined(sim, A);
		await expect(confirmRebirth(String(userId), 0)).rejects.toThrow();
		expect(await GamePlayerPushModel.countDocuments({})).toBe(0);
		const answer = await revsOf(sim, [A]);
		expect(answer.hot).toBeUndefined();
		expect(answer.notices).toBeUndefined();
	});
});

describe("the in-game confirm (economy.rebirth)", () => {
	const confirmInGame = async (from: number, count?: number) => {
		const sim = await simServer();
		await joined(sim, A);
		const row = sim.emit(
			"economy.rebirth",
			A,
			{ from, ...(count === undefined ? {} : { count }) },
			{ immediate: true }
		);
		const { responses, results } = await sim.flush();
		return {
			body: responses[0]?.body,
			result: results.get(sim.eventId(row.seq)),
		};
	};

	test("the same rebirth as the website: result, hot values and the notice", async () => {
		await seedChests();
		const userId = await makePlayer(READY);
		const { body, result } = await confirmInGame(0);
		expect(result?.status).toBe("applied");
		expect(result?.result).toMatchObject({
			boostPct: 150,
			chests: 1,
			from: 0,
			levelAfter: 25,
			levelBefore: 151,
			spentXp: SPENT,
			to: 1,
		});
		expect(body?.hot[A]).toMatchObject(REBORN_HOT);
		expect(
			body?.notices.find((n) => n.kind === "economy.rebirth")
		).toMatchObject({ data: REBORN_NOTICE, steamId: A });
		expect((await profileOf(A))?.rebirth).toMatchObject({
			count: 1,
			spentXp: SPENT,
		});
		expect(await chestsOf(userId)).toBe(1);
		// Shown in the answer itself: nothing waits for the revs.
		expect(await GamePlayerPushModel.countDocuments({})).toBe(0);
	});

	test("the number the player picked, and one when an old plugin sends none", async () => {
		await seedChests();
		const userId = await makePlayer(xpForLevel(1200));
		const none = await confirmInGame(0);
		expect(none.result?.result).toMatchObject({ chests: 1, from: 0, to: 1 });
		const two = await confirmInGame(1, 2);
		expect(two.result?.result).toMatchObject({
			chests: 2,
			from: 1,
			levelAfter: 596,
			to: 3,
		});
		expect(await chestsOf(userId)).toBe(3);
	});

	test("more than the XP pays for: REBIRTH_CHANGED, none is done", async () => {
		await seedChests();
		const userId = await makePlayer(READY);
		const { body, result } = await confirmInGame(0, 2);
		expect(result).toMatchObject({
			code: "REBIRTH_CHANGED",
			status: "rejected",
		});
		expect(body?.notices ?? []).toHaveLength(0);
		expect((await profileOf(A))?.rebirth).toBeUndefined();
		expect(await chestsOf(userId)).toBe(0);
	});

	test("below the level: LEVEL_TOO_LOW, nothing changes", async () => {
		await makePlayer(SPENT - 1);
		const { body, result } = await confirmInGame(0);
		expect(result).toMatchObject({
			code: "LEVEL_TOO_LOW",
			status: "rejected",
		});
		expect(body?.notices ?? []).toHaveLength(0);
		expect((await profileOf(A))?.rebirth).toBeUndefined();
	});

	test("a stale count: REBIRTH_CHANGED", async () => {
		await makePlayer(READY, 1);
		const { result } = await confirmInGame(0);
		expect(result).toMatchObject({
			code: "REBIRTH_CHANGED",
			status: "rejected",
		});
		expect((await profileOf(A))?.rebirth?.count).toBe(1);
	});
});
