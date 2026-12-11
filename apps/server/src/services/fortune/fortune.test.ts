// Fort Fortune services against a real replica set, the player's own moves:
// reading the game, spins from the server clock, every line the reels pay,
// the daily check-in, building and repairing, XP once per map, the hits log,
// and a pending action that blocks the next spin until it is played or its
// time runs out (on the player's next call or the sweep job).
import { beforeEach, describe, expect, test } from "bun:test";
import {
	FORTUNE_LAST_MAP,
	FORTUNE_RULES,
	fortuneMap,
} from "@hype/contracts/fortune-catalog";
import {
	fortuneCoins,
	fortuneMapXp,
	fortuneRepairCost,
	fortuneStageCost,
} from "@hype/contracts/fortune-rules";
import { FortuneHitModel, mongoose } from "@hype/db";

import { profileOf, setupTestDb } from "../commerce/test-helpers";
import { expireFortunePending } from "./expire";
import {
	buildFortune,
	checkInFortune,
	getFortune,
	readFortuneHits,
	repairFortune,
	spinFortune,
} from "./fortune";
import {
	at,
	boardOf,
	built,
	HOUR_MS,
	hitBy,
	opts,
	pendingAttack,
	player,
	resetFortune,
	rival,
	rolls,
	setBoard,
	T0,
} from "./test-helpers";

const UUID = /^[0-9a-f-]{36}$/u;

setupTestDb("fortune");
beforeEach(resetFortune);

const MIN = 60_000;
const { pendingMs, regenCap, regenMs } = FORTUNE_RULES;

const scoreOf = async (userId: mongoose.Types.ObjectId) =>
	(await profileOf(userId))?.score ?? 0;

describe("a new game", () => {
	test("shows a full tank on the first map and writes nothing", async () => {
		const p = await player();
		const state = await getFortune(p.id, opts(T0));
		expect(state.spins.count).toBe(regenCap);
		expect(state.spins.nextInSeconds).toBeNull();
		expect(state.coins).toBe(0);
		expect(state.map.mapId).toBe("2fort");
		expect(state.map.landmarks.every((l) => l.stage === 0)).toBe(true);
		expect(state.level).toBe(1);
		expect(state.pending).toBeNull();
		expect(state.hits).toEqual({ items: [], unread: 0 });
		expect(state.checkIn.done).toBe(false);
		expect(state.bets).toEqual([1, 2, 3, 5]);
		expect(await boardOf(p.userId)).toBeNull();
	});

	test("a user without a profile is PROFILE_NOT_FOUND", async () => {
		const id = String(new mongoose.Types.ObjectId());
		await expect(getFortune(id, opts(T0))).rejects.toMatchObject({
			code: "PROFILE_NOT_FOUND",
			status: 404,
		});
		await expect(spinFortune(id, 1, opts(T0))).rejects.toMatchObject({
			code: "PROFILE_NOT_FOUND",
		});
	});
});

describe("spin", () => {
	test("the bet leaves the tank and the server's reels decide", async () => {
		const p = await player();
		const result = await spinFortune(p.id, 1, opts(T0, rolls()));
		expect(result.reels).toEqual(["rocket", "knife", "uber"]);
		expect(result.outcome).toEqual({ kind: "none" });
		expect(result.coins).toBe(0);
		expect(result.paylines).toEqual([]);
		expect(result.spinId).toMatch(UUID);
		expect(result.state.spins.count).toBe(regenCap - 1);
		const board = await boardOf(p.userId);
		expect(board?.firstSpinAt).toEqual(T0);
		expect(board?.lastSpinAt).toEqual(T0);
	});

	test("a later spin keeps the first spin's time", async () => {
		const p = await player();
		await spinFortune(p.id, 1, opts(T0));
		await spinFortune(p.id, 2, opts(at(MIN)));
		const board = await boardOf(p.userId);
		expect(board?.firstSpinAt).toEqual(T0);
		expect(board?.lastSpinAt).toEqual(at(MIN));
		expect(board?.spins).toBe(regenCap - 3);
	});

	test("coins and Australium pay by count, times the bet", async () => {
		const p = await player();
		const three = await spinFortune(
			p.id,
			2,
			opts(T0, rolls(["coin", "coin", "coin"]))
		);
		expect(three.outcome).toEqual({ coins: 1000, kind: "coins" });
		expect(three.paylines).toEqual([0, 1, 2]);
		const mixed = await spinFortune(
			p.id,
			1,
			opts(T0, rolls(["australium", "coin", "rocket"]))
		);
		expect(mixed.coins).toBe(175);
		expect(mixed.paylines).toEqual([0, 1]);
		expect(mixed.spinId).not.toBe(three.spinId);
		expect(mixed.state.coins).toBe(1175);
	});

	test("wins grow with the map", async () => {
		const p = await player();
		await setBoard(p, { mapIndex: 1 });
		const result = await spinFortune(
			p.id,
			1,
			opts(T0, rolls(["coin", "coin", "coin"]))
		);
		expect(result.coins).toBe(fortuneCoins(500, 1, 1));
		expect(result.coins).toBeGreaterThan(500);
	});

	test("three Sandviches give spins back", async () => {
		const p = await player();
		const result = await spinFortune(
			p.id,
			1,
			opts(T0, rolls(["sandvich", "sandvich", "sandvich"]))
		);
		expect(result.outcome).toEqual({
			kind: "spins",
			spins: FORTUNE_RULES.sandvichSpins,
		});
		expect(result.state.spins.count).toBe(
			regenCap - 1 + FORTUNE_RULES.sandvichSpins
		);
	});

	test("three Ubers add one per bet point up to the cap, the rest pays coins", async () => {
		const p = await player();
		await setBoard(p, { shields: 2 });
		const ubers = rolls(["uber", "uber", "uber"], ["uber", "uber", "uber"]);
		const first = await spinFortune(p.id, 2, opts(T0, ubers));
		expect(first.outcome).toEqual({ added: true, kind: "shield" });
		expect(first.state.shields).toEqual({ cap: 3, count: 3 });
		expect(first.coins).toBe(FORTUNE_RULES.shieldFullCoins);
		const full = await spinFortune(p.id, 1, opts(T0, ubers));
		expect(full.outcome).toEqual({ added: false, kind: "shield" });
		expect(full.coins).toBe(FORTUNE_RULES.shieldFullCoins);
	});

	test("three rockets or knives with nobody to hit pay coins instead", async () => {
		const p = await player();
		const rockets = await spinFortune(
			p.id,
			1,
			opts(T0, rolls(["rocket", "rocket", "rocket"]))
		);
		expect(rockets.outcome).toEqual({
			coins: FORTUNE_RULES.attackNoTargetCoins,
			kind: "coins",
		});
		const knives = await spinFortune(
			p.id,
			1,
			opts(T0, rolls(["knife", "knife", "knife"]))
		);
		expect(knives.outcome).toEqual({
			coins: FORTUNE_RULES.raidNoTargetCoins,
			kind: "coins",
		});
		expect(knives.state.pending).toBeNull();
	});

	test("NO_SPINS when the tank holds less than the bet; nothing changes", async () => {
		const p = await player();
		await setBoard(p, { spins: 2, spinsAt: T0 });
		await expect(spinFortune(p.id, 3, opts(T0))).rejects.toMatchObject({
			code: "NO_SPINS",
			status: 409,
		});
		const board = await boardOf(p.userId);
		expect(board?.spins).toBe(2);
		expect(board?.firstSpinAt).toBeNull();
	});

	test("spins come back on the server clock, one per interval, up to the cap", async () => {
		const p = await player();
		await setBoard(p, { spins: 0, spinsAt: T0 });
		const later = at(2 * regenMs + 5 * MIN);
		const state = await getFortune(p.id, opts(later));
		expect(state.spins.count).toBe(2);
		expect(state.spins.nextInSeconds).toBe((regenMs - 5 * MIN) / 1000);
		await expect(spinFortune(p.id, 3, opts(later))).rejects.toMatchObject({
			code: "NO_SPINS",
		});
		await spinFortune(p.id, 2, opts(later));
		const full = await getFortune(p.id, opts(at(100 * regenMs)));
		expect(full.spins.count).toBe(regenCap);
	});
});

describe("check-in", () => {
	test("bonus spins once per UTC day", async () => {
		const p = await player();
		const first = await checkInFortune(p.id, opts(T0));
		expect(first.spins).toBe(FORTUNE_RULES.checkInSpins);
		expect(first.state.spins.count).toBe(regenCap + FORTUNE_RULES.checkInSpins);
		expect(first.state.checkIn.done).toBe(true);
		await expect(
			checkInFortune(p.id, opts(at(13 * HOUR_MS)))
		).rejects.toMatchObject({ code: "ALREADY_CHECKED_IN", status: 409 });
		// 14 hours after 10:00 UTC is the next UTC day.
		const next = await checkInFortune(p.id, opts(at(14 * HOUR_MS)));
		expect(next.spins).toBe(FORTUNE_RULES.checkInSpins);
	});

	test("bonus spins stop at the bonus cap", async () => {
		const p = await player();
		await setBoard(p, { spins: FORTUNE_RULES.bonusCap - 5, spinsAt: T0 });
		const result = await checkInFortune(p.id, opts(T0));
		expect(result.spins).toBe(5);
		expect(result.state.spins.count).toBe(FORTUNE_RULES.bonusCap);
	});
});

describe("build and repair", () => {
	test("builds the next stage with coins", async () => {
		const p = await player();
		await setBoard(p, { coins: 1000 });
		const cost = fortuneStageCost(0, 0, 1);
		const result = await buildFortune(p.id, "red-fort", opts(T0));
		expect(result).toMatchObject({
			landmarkId: "red-fort",
			mapComplete: false,
			nextMapId: null,
			reward: null,
			spentCoins: cost,
			stage: 1,
			stageBefore: 0,
		});
		expect(result.state.coins).toBe(1000 - cost);
		expect(result.state.stars).toBe(1);
		expect((await boardOf(p.userId))?.stars).toBe(1);
	});

	test("refused moves change nothing", async () => {
		const p = await player();
		await setBoard(p, {
			coins: 100,
			landmarks: [{ damaged: true, stage: 1 }, ...built(0, 3, 0, 0)],
		});
		for (const [move, landmarkId, code] of [
			[buildFortune, "bridge", "NO_COINS"],
			[buildFortune, "red-fort", "LANDMARK_DAMAGED"],
			[buildFortune, "blu-fort", "LANDMARK_FINISHED"],
			[buildFortune, "rocket", "LANDMARK_NOT_FOUND"],
			[repairFortune, "bridge", "LANDMARK_NOT_DAMAGED"],
			[repairFortune, "rocket", "LANDMARK_NOT_FOUND"],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one move at a time, readable failures
			await expect(move(p.id, landmarkId, opts(T0))).rejects.toMatchObject({
				code,
			});
		}
		const board = await boardOf(p.userId);
		expect(board?.coins).toBe(100);
		expect(board?.v).toBe(0);
	});

	test("a repair keeps the stage and opens the next build", async () => {
		const p = await player();
		const cost = fortuneRepairCost(0, 0, 2);
		await setBoard(p, {
			coins: cost + fortuneStageCost(0, 0, 3),
			landmarks: [{ damaged: true, stage: 2 }, ...built(0, 0, 0, 0)],
		});
		const repaired = await repairFortune(p.id, "red-fort", opts(T0));
		expect(repaired.spentCoins).toBe(cost);
		expect(repaired.stage).toBe(2);
		expect(repaired.state.map.landmarks[0]?.damaged).toBe(false);
		const next = await buildFortune(p.id, "red-fort", opts(T0));
		expect(next.stage).toBe(3);
		expect(next.state.coins).toBe(0);
	});

	test("finishing a map moves on and grants its XP once", async () => {
		const p = await player();
		await setBoard(p, { coins: 10_000, landmarks: built(3, 3, 3, 3, 2) });
		const before = await scoreOf(p.userId);
		const result = await buildFortune(p.id, "intel-room", opts(T0));
		expect(result).toMatchObject({
			mapComplete: true,
			nextMapId: "well",
			reward: { xp: fortuneMapXp(0) },
		});
		expect(result.state.map.mapId).toBe("well");
		expect(result.state.level).toBe(2);
		expect(result.state.stars).toBe(15);
		expect(await scoreOf(p.userId)).toBe(before + fortuneMapXp(0));
	});

	test("the last map pays once; rebuilding it after a hit pays nothing", async () => {
		const p = await player();
		const last = fortuneMap(FORTUNE_LAST_MAP);
		const lastId = last.landmarks[4]?.id ?? "";
		await setBoard(p, {
			coins: 1_000_000,
			landmarks: built(3, 3, 3, 3, 2),
			mapIndex: FORTUNE_LAST_MAP,
			mapsDone: FORTUNE_LAST_MAP,
		});
		const before = await scoreOf(p.userId);
		const first = await buildFortune(p.id, lastId, opts(T0));
		expect(first).toMatchObject({
			mapComplete: true,
			nextMapId: null,
			reward: { xp: fortuneMapXp(FORTUNE_LAST_MAP) },
		});
		expect(first.state.map.mapId).toBe(last.id);
		const xp = before + fortuneMapXp(FORTUNE_LAST_MAP);
		expect(await scoreOf(p.userId)).toBe(xp);

		await setBoard(p, {
			landmarks: [...built(3, 3, 3, 3), { damaged: true, stage: 3 }],
		});
		const again = await repairFortune(p.id, lastId, opts(T0));
		expect(again).toMatchObject({
			mapComplete: true,
			nextMapId: null,
			reward: null,
		});
		expect(await scoreOf(p.userId)).toBe(xp);
	});
});

describe("hits log", () => {
	test("lists who hit the player and marks it read", async () => {
		const p = await player();
		const a = await rival();
		await setBoard(p, { hitsUnread: 2 });
		await hitBy(a, p, at(-2 * HOUR_MS));
		await hitBy(a, p, at(-HOUR_MS), { coinsLost: 300, kind: "raid" });
		const state = await getFortune(p.id, opts(T0));
		expect(state.hits.unread).toBe(2);
		expect(state.hits.items.map((h) => h.kind)).toEqual(["raid", "attack"]);
		expect(state.hits.items[0]).toMatchObject({
			blocked: false,
			canRevenge: true,
			coinsLost: 300,
			landmarkId: null,
		});
		expect(Object.keys(state.hits.items[0]?.by ?? {}).sort()).toEqual([
			"avatarUrl",
			"level",
			"name",
			"steamId",
		]);
		const read = await readFortuneHits(p.id, opts(T0));
		expect(read.state.hits.unread).toBe(0);
		expect((await boardOf(p.userId))?.hitsUnread).toBe(0);
	});

	test("revenge closes after its window", async () => {
		const p = await player();
		const a = await rival();
		await hitBy(a, p, at(-(FORTUNE_RULES.revengeDays * 24 + 1) * HOUR_MS));
		const state = await getFortune(p.id, opts(T0));
		expect(state.hits.items[0]?.canRevenge).toBe(false);
	});
});

describe("a pending action", () => {
	test("blocks the next spin", async () => {
		const p = await player();
		const target = await rival();
		await setBoard(p, { pending: pendingAttack(target.userId) });
		await expect(spinFortune(p.id, 1, opts(T0))).rejects.toMatchObject({
			code: "PENDING_ACTION",
			status: 409,
		});
		expect((await boardOf(p.userId))?.spins).toBe(regenCap);
		const state = await getFortune(p.id, opts(T0));
		expect(state.pending).toMatchObject({
			bet: 1,
			expiresInSeconds: pendingMs / 1000,
			kind: "attack",
			target: { steamId: target.steamId },
		});
	});

	test("past its time it pays the blocked amount on the next call, and nothing is hit", async () => {
		const p = await player();
		const target = await rival();
		await setBoard(p, { pending: pendingAttack(target.userId, 2) });
		const late = at(pendingMs + MIN);
		const state = await getFortune(p.id, opts(late));
		expect(state.pending).toBeNull();
		expect(state.coins).toBe(
			fortuneCoins(FORTUNE_RULES.attackBlockedCoins, 0, 2)
		);
		expect(await FortuneHitModel.countDocuments({})).toBe(0);
		expect((await boardOf(target.userId))?.landmarks).toEqual(
			built(1, 1, 1, 0, 0)
		);
		const spun = await spinFortune(p.id, 1, opts(late));
		expect(spun.state.pending).toBeNull();
	});

	test("the sweep job plays out actions nobody came back to", async () => {
		const p = await player();
		const q = await player();
		const target = await rival();
		await setBoard(p, { pending: pendingAttack(target.userId) });
		await setBoard(q, {
			pending: pendingAttack(target.userId, 1, at(HOUR_MS)),
		});
		const late = at(pendingMs + MIN);
		expect(await expireFortunePending({ now: late })).toEqual({
			expired: 1,
			skipped: 0,
		});
		expect((await boardOf(p.userId))?.pending).toBeNull();
		expect((await boardOf(p.userId))?.coins).toBe(
			FORTUNE_RULES.attackBlockedCoins
		);
		expect((await boardOf(q.userId))?.pending).not.toBeNull();
		expect(await expireFortunePending({ now: late })).toEqual({
			expired: 0,
			skipped: 0,
		});
	});
});
