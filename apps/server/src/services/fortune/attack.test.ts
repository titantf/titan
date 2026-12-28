// Fort Fortune attacks against a real replica set: whom three rockets pick
// (real, active players only, never yourself, a new or idle player, a player
// you hit within the cooldown or one just hit), what an attack does to a
// landmark, the Uber block, revenge, switching to a friend or a revenge
// target without a new roll, an attack whose target has nothing left to hit,
// and the player cards (no private fields).
import { beforeEach, describe, expect, test } from "bun:test";
import { FORTUNE_RULES } from "@hype/contracts/fortune-catalog";
import { fortuneCoins } from "@hype/contracts/fortune-rules";
import { FortuneBoardModel, FortuneHitModel } from "@hype/db";

import { setupTestDb } from "../commerce/test-helpers";
import {
	attackFortune,
	getFortune,
	spinFortune,
	switchFortuneTarget,
} from "./fortune";
import {
	at,
	BLANK,
	befriend,
	boardOf,
	built,
	DAY_MS,
	HOUR_MS,
	hitBy,
	hitsOn,
	opts,
	type Player,
	pendingAttack,
	player,
	resetFortune,
	rival,
	rolls,
	setBoard,
	T0,
	veteran,
} from "./test-helpers";

setupTestDb("fortune-attack");
beforeEach(resetFortune);

const MIN = 60_000;
const rockets = () => rolls(["rocket", "rocket", "rocket"]);
const CARD_KEYS = ["avatarUrl", "level", "name", "steamId"];

/** A player with a pending attack on `target`. */
async function attacker(target: Player, bet = 1) {
	const me = await player();
	await setBoard(me, { pending: pendingAttack(target.userId, bet) });
	return me;
}

describe("whom three rockets pick", () => {
	test("an active player with something built, the most recently active first", async () => {
		const me = await player();
		await rival({ lastSpinAt: at(-2 * HOUR_MS) });
		const recent = await rival({
			lastHitAt: at(-FORTUNE_RULES.targetRestMs - MIN),
		});
		const result = await spinFortune(me.id, 2, opts(T0, rockets()));
		expect(result.outcome).toEqual({ kind: "attack" });
		expect(result.coins).toBe(0);
		expect(result.state.pending).toMatchObject({
			bet: 2,
			expiresInSeconds: FORTUNE_RULES.pendingMs / 1000,
			kind: "attack",
			target: { steamId: recent.steamId },
		});
		const { pending } = result.state;
		if (pending?.kind !== "attack") {
			throw new Error("no attack");
		}
		expect(pending.map.mapId).toBe("2fort");
		expect(pending.map.landmarks.map((l) => l.attackable)).toEqual([
			true,
			true,
			true,
			false,
			false,
		]);
		expect(Object.keys(pending.target).sort()).toEqual(CARD_KEYS);
	});

	const protectedCases: [string, (me: Player) => Promise<unknown>][] = [
		["a new player", () => rival({ firstSpinAt: at(-2 * HOUR_MS) })],
		[
			"an idle player",
			() => rival({ lastSpinAt: at(-FORTUNE_RULES.inactiveMs - MIN) }),
		],
		[
			"a player with nothing built",
			() => rival({ landmarks: built(0, 0, 0, 0, 0) }),
		],
		[
			"a player who never spun",
			async () => setBoard(await player(), { landmarks: built(1, 1, 1, 0, 0) }),
		],
		["a player hit moments ago", () => rival({ lastHitAt: at(-10 * MIN) })],
		[
			"a player this attacker hit within the cooldown",
			async (me) => hitBy(me, await rival(), at(-HOUR_MS)),
		],
		["yourself", (me) => setBoard(me, veteran())],
	];

	for (const [name, setup] of protectedCases) {
		test(`never ${name}: the line pays coins instead`, async () => {
			const me = await player();
			await setup(me);
			const result = await spinFortune(me.id, 1, opts(T0, rockets()));
			expect(result.outcome).toEqual({
				coins: FORTUNE_RULES.attackNoTargetCoins,
				kind: "coins",
			});
			expect(result.state.pending).toBeNull();
		});
	}
});

describe("attack", () => {
	test("damages a standing landmark and pays the hit", async () => {
		const target = await rival();
		const me = await attacker(target);
		const result = await attackFortune(me.id, "red-fort", opts(at(MIN)));
		expect(result).toMatchObject({
			blocked: false,
			coinsWon: FORTUNE_RULES.attackHitCoins,
			damagedAfter: true,
			landmarkId: "red-fort",
			shieldsLeft: null,
			stageAfter: 1,
			target: { level: 1, steamId: target.steamId },
		});
		expect(Object.keys(result.target).sort()).toEqual(CARD_KEYS);
		expect(result.state.pending).toBeNull();
		expect(result.state.coins).toBe(FORTUNE_RULES.attackHitCoins);
		const after = await boardOf(target.userId);
		expect(after?.landmarks[0]).toEqual({ damaged: true, stage: 1 });
		expect(after?.hitsUnread).toBe(1);
		expect(after?.lastHitAt).toEqual(at(MIN));
		const [hit] = await hitsOn(target.userId);
		expect(hit).toMatchObject({
			blocked: false,
			coinsLost: 0,
			kind: "attack",
			landmarkId: "red-fort",
			mapId: "2fort",
		});
		expect(String(hit?.attackerId)).toBe(me.id);
		// The other player's private fields never leave the service.
		const json = JSON.stringify(result);
		expect(json).not.toContain(target.id);
		expect(json).not.toContain("tradeUrl");
	});

	test("a damaged landmark loses a stage; the bet multiplies the pay", async () => {
		const target = await rival({
			landmarks: [{ damaged: true, stage: 2 }, ...built(1, 0, 0, 0)],
		});
		const me = await attacker(target, 3);
		const result = await attackFortune(me.id, "red-fort", opts(T0));
		expect(result.stageAfter).toBe(1);
		expect(result.damagedAfter).toBe(true);
		expect(result.coinsWon).toBe(
			fortuneCoins(FORTUNE_RULES.attackHitCoins, 0, 3)
		);
		// The stage is gone, the star of having built it is not.
		expect((await boardOf(target.userId))?.stars).toBe(3);
	});

	test("an Uber blocks it: nothing breaks and the pay is smaller", async () => {
		const target = await rival({ shields: 2 });
		const me = await attacker(target);
		const result = await attackFortune(me.id, "red-fort", opts(T0));
		expect(result).toMatchObject({
			blocked: true,
			coinsWon: FORTUNE_RULES.attackBlockedCoins,
			damagedAfter: false,
			shieldsLeft: 1,
			stageAfter: 1,
		});
		const after = await boardOf(target.userId);
		expect(after?.shields).toBe(1);
		expect(after?.landmarks).toEqual(built(1, 1, 1, 0, 0));
		expect((await hitsOn(target.userId))[0]?.blocked).toBe(true);
	});

	test("refused attacks keep the pending attack", async () => {
		const target = await rival();
		const me = await attacker(target);
		const other = await player();
		for (const [userId, landmarkId, code, status] of [
			[me.id, "sewers", "NOT_ATTACKABLE", 409],
			[me.id, "rocket", "LANDMARK_NOT_FOUND", 404],
			[other.id, "red-fort", "NO_PENDING_ATTACK", 409],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one attack at a time, readable failures
			await expect(
				attackFortune(userId, landmarkId, opts(T0))
			).rejects.toMatchObject({ code, status });
		}
		expect((await boardOf(me.userId))?.pending?.kind).toBe("attack");
		expect(await FortuneHitModel.countDocuments({})).toBe(0);
	});

	test("hitting back marks the target's hits on you as revenged", async () => {
		const target = await rival();
		const me = await attacker(target);
		await hitBy(target, me, at(-DAY_MS));
		const before = await getFortune(me.id, opts(T0));
		expect(before.hits.items[0]?.canRevenge).toBe(true);
		await attackFortune(me.id, "red-fort", opts(T0));
		const after = await getFortune(me.id, opts(T0));
		expect(after.hits.items[0]?.canRevenge).toBe(false);
		expect((await hitsOn(me.userId))[0]?.revengedAt).toEqual(T0);
	});
});

describe("a target with nothing left to hit", () => {
	/** Their next map, as it stands right after they finished one. */
	const nextMap = { landmarks: built(0, 0, 0, 0, 0), mapIndex: 1, mapsDone: 1 };

	test("the attack ends at once with the blocked amount, paid once", async () => {
		const target = await rival();
		const me = await attacker(target, 2);
		await setBoard(target, nextMap);
		const state = await getFortune(me.id, opts(at(MIN)));
		expect(state.pending).toBeNull();
		const paid = fortuneCoins(FORTUNE_RULES.attackBlockedCoins, 0, 2);
		expect(state.coins).toBe(paid);
		expect((await getFortune(me.id, opts(at(MIN)))).coins).toBe(paid);
		expect(await FortuneHitModel.countDocuments({})).toBe(0);
		expect((await boardOf(target.userId))?.hitsUnread).toBe(0);
	});

	test("the next spin goes through", async () => {
		const target = await rival();
		const me = await attacker(target);
		await setBoard(target, nextMap);
		const spun = await spinFortune(me.id, 1, opts(at(MIN), rolls(BLANK)));
		expect(spun.outcome).toEqual({ kind: "none" });
		expect(spun.state.pending).toBeNull();
		expect(spun.state.coins).toBe(FORTUNE_RULES.attackBlockedCoins);
	});

	test("a target without a board ends it too", async () => {
		const target = await rival();
		const me = await attacker(target);
		await FortuneBoardModel.deleteOne({ userId: target.userId });
		const state = await getFortune(me.id, opts(at(MIN)));
		expect(state.pending).toBeNull();
		expect(state.coins).toBe(FORTUNE_RULES.attackBlockedCoins);
	});

	test("it waits while there is a friend to switch to", async () => {
		const target = await rival();
		const me = await attacker(target);
		const friend = await rival();
		await befriend(me.userId, friend.userId, 5);
		await setBoard(target, nextMap);
		const { coins, pending } = await getFortune(me.id, opts(at(MIN)));
		expect(coins).toBe(0);
		if (pending?.kind !== "attack") {
			throw new Error("no attack");
		}
		expect(pending.map.landmarks.some((l) => l.attackable)).toBe(false);
		expect(pending.canSwitch.map((c) => c.steamId)).toEqual([friend.steamId]);
	});
});

describe("switching the target", () => {
	test("to a friend: same bet and timer, no new roll", async () => {
		const target = await rival();
		const me = await attacker(target, 2);
		const friend = await rival({ landmarks: built(2, 0, 0, 0, 0) });
		await befriend(me.userId, friend.userId, 5);
		const before = await boardOf(me.userId);
		const shown = await getFortune(me.id, opts(T0));
		if (shown.pending?.kind !== "attack") {
			throw new Error("no attack");
		}
		expect(shown.pending.canSwitch.map((c) => c.steamId)).toEqual([
			friend.steamId,
		]);
		const result = await switchFortuneTarget(me.id, friend.steamId, opts(T0));
		expect(result.pending.target.steamId).toBe(friend.steamId);
		expect(result.pending.bet).toBe(2);
		expect(result.pending.canSwitch).toEqual([]);
		expect(result.pending.map.landmarks[0]?.stage).toBe(2);
		const after = await boardOf(me.userId);
		expect(after?.pending?.id).toEqual(before?.pending?.id);
		expect(after?.pending?.expiresAt).toEqual(before?.pending?.expiresAt);
		expect(after?.spins).toBe(before?.spins);
		expect(String(after?.pending?.targetId)).toBe(friend.id);
		const hit = await attackFortune(me.id, "red-fort", opts(T0));
		expect(hit.target.steamId).toBe(friend.steamId);
	});

	test("to a player who hit you within the revenge window", async () => {
		const me = await attacker(await rival());
		const foe = await rival();
		await hitBy(foe, me, at(-2 * DAY_MS));
		const result = await switchFortuneTarget(me.id, foe.steamId, opts(T0));
		expect(result.pending.target.steamId).toBe(foe.steamId);
	});

	test("the current target again changes nothing", async () => {
		const target = await rival();
		const me = await attacker(target);
		const result = await switchFortuneTarget(me.id, target.steamId, opts(T0));
		expect(result.pending.target.steamId).toBe(target.steamId);
		expect((await boardOf(me.userId))?.v).toBe(0);
	});

	test("refused switches", async () => {
		const me = await attacker(await rival());
		const stranger = await rival();
		const oldFoe = await rival();
		await hitBy(oldFoe, me, at(-8 * DAY_MS));
		const newFriend = await rival();
		await befriend(me.userId, newFriend.userId, 1);
		const newPlayer = await rival({ firstSpinAt: at(-2 * HOUR_MS) });
		await befriend(me.userId, newPlayer.userId, 5);
		const cooled = await rival();
		await befriend(me.userId, cooled.userId, 5);
		await hitBy(me, cooled, at(-HOUR_MS));
		const unknown = await player();
		for (const [steamId, code, status] of [
			[me.steamId, "CANNOT_TARGET_SELF", 400],
			[unknown.steamId, "PLAYER_NOT_FOUND", 404],
			[stranger.steamId, "TARGET_NOT_ALLOWED", 403],
			[oldFoe.steamId, "TARGET_NOT_ALLOWED", 403],
			[newFriend.steamId, "TARGET_NOT_ALLOWED", 403],
			[newPlayer.steamId, "TARGET_PROTECTED", 409],
			[cooled.steamId, "TARGET_PROTECTED", 409],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one switch at a time, readable failures
			await expect(
				switchFortuneTarget(me.id, steamId, opts(T0))
			).rejects.toMatchObject({ code, status });
		}
		expect((await boardOf(me.userId))?.v).toBe(0);
	});

	test("NO_PENDING_ATTACK without one", async () => {
		const me = await player();
		const friend = await rival();
		await befriend(me.userId, friend.userId, 5);
		await spinFortune(me.id, 1, opts(T0, rolls(BLANK)));
		await expect(
			switchFortuneTarget(me.id, friend.steamId, opts(T0))
		).rejects.toMatchObject({ code: "NO_PENDING_ATTACK", status: 409 });
	});
});
