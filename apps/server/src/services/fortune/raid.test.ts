// Fort Fortune raids against a real replica set: the pot is a share of what
// the target holds above their floor, taken out of their stash when the raid
// starts (the crates are committed before the first pick), inside the
// attacker's caps per target and day and per week; picks, the last pick
// closing the raid, the rest going back, and a raid nobody finished. Also
// the leaderboard and another player's map (cards only, no private fields).
import { beforeEach, describe, expect, test } from "bun:test";
import { FORTUNE_RULES } from "@hype/contracts/fortune-catalog";
import {
	fortuneRaidCrates,
	fortuneRaidFloor,
	fortuneRaidPairDailyCap,
	fortuneRaidWeeklyCap,
} from "@hype/contracts/fortune-rules";
import { FortuneBoardModel } from "@hype/db";

import { setupTestDb } from "../commerce/test-helpers";
import { getFortune, pickFortuneCrate, spinFortune } from "./fortune";
import { fortuneLeaderboard, fortunePlayerView } from "./leaderboard";
import {
	at,
	BLANK,
	boardOf,
	built,
	HOUR_MS,
	hitBy,
	hitsOn,
	opts,
	type Player,
	player,
	resetFortune,
	rival,
	rolls,
	setBoard,
	T0,
} from "./test-helpers";

setupTestDb("fortune-raid");
beforeEach(resetFortune);

const MIN = 60_000;
const knives = () => rolls(["knife", "knife", "knife"]);
const CARD_KEYS = ["avatarUrl", "level", "name", "steamId"];

/** `me` spins three knives at `bet` and returns the stored raid. */
async function raid(me: Player, bet = 1, now = T0) {
	const result = await spinFortune(me.id, bet, opts(now, knives()));
	const pending = (await boardOf(me.userId))?.pending;
	return { pending, result };
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

describe("a raid starts", () => {
	test("its pot leaves the target's stash and the crates are fixed", async () => {
		const me = await player();
		const target = await rival({ coins: 10_400 });
		const { pending, result } = await raid(me);
		expect(result.outcome).toEqual({ kind: "raid" });
		// 12% of the 10,000 above the floor, at bet 1.
		const pot = 1200;
		expect(pending?.crates.slice().sort((a, b) => a - b)).toEqual(
			fortuneRaidCrates(pot).sort((a, b) => a - b)
		);
		expect(String(pending?.targetId)).toBe(target.id);
		expect((await boardOf(target.userId))?.coins).toBe(10_400 - pot);
		expect(result.state.pending).toEqual({
			bet: 1,
			expiresInSeconds: FORTUNE_RULES.pendingMs / 1000,
			kind: "raid",
			mapId: "2fort",
			opened: [],
			picks: FORTUNE_RULES.raidPicks,
			spots: 4,
			stashCoins: 10_000,
			target: expect.objectContaining({ steamId: target.steamId }),
		});
		// The client never sees what a closed crate holds.
		expect(JSON.stringify(result)).not.toContain('"crates"');
	});

	test("never below the floor, and a player at the floor is not raided", async () => {
		const me = await player();
		const poor = await rival({ coins: FORTUNE_RULES.raidFloorCoins });
		const none = await raid(me);
		expect(none.result.outcome).toEqual({
			coins: FORTUNE_RULES.raidNoTargetCoins,
			kind: "coins",
		});
		await setBoard(poor, { coins: fortuneRaidFloor(0) + 100 });
		const { pending } = await raid(me, 5);
		expect(sum(pending?.crates ?? [])).toBe(60);
		expect((await boardOf(poor.userId))?.coins).toBe(fortuneRaidFloor(0) + 40);
	});

	test("two raiders on one target never take the same coins", async () => {
		const target = await rival({ coins: 10_400 });
		const first = await raid(await player());
		const second = await raid(await player());
		const pots = [first, second].map((r) => sum(r.pending?.crates ?? []));
		expect(pots).toEqual([1200, 1056]);
		expect((await boardOf(target.userId))?.coins).toBe(10_400 - 1200 - 1056);
	});

	test("the daily cap per target holds", async () => {
		const me = await player();
		const target = await rival({ coins: 100_000 });
		const cap = fortuneRaidPairDailyCap(0);
		// Earlier today, outside the pair cooldown.
		const earlier = at(-9 * HOUR_MS);
		await hitBy(me, target, earlier, { coinsLost: cap - 100, kind: "raid" });
		const { pending } = await raid(me);
		expect(sum(pending?.crates ?? [])).toBe(100);
		await setBoard(me, { pending: null });
		await hitBy(me, target, earlier, { coinsLost: 100, kind: "raid" });
		const capped = await raid(me);
		expect(capped.result.outcome.kind).toBe("coins");
	});

	test("the weekly cap holds: the stated bound", async () => {
		const me = await player();
		const other = await player();
		await rival({ coins: 100_000 });
		const cap = fortuneRaidWeeklyCap(0);
		expect(cap).toBe(
			FORTUNE_RULES.raidWeeklyPots * FORTUNE_RULES.raidPotCapCoins
		);
		await hitBy(me, other, at(-HOUR_MS), { coinsLost: cap - 50, kind: "raid" });
		const { pending } = await raid(me);
		expect(sum(pending?.crates ?? [])).toBe(50);
		await setBoard(me, { pending: null });
		await hitBy(me, other, at(-HOUR_MS), { coinsLost: 50, kind: "raid" });
		expect((await raid(me)).result.outcome.kind).toBe("coins");
	});
});

describe("picks", () => {
	test("three picks, then the rest goes back to the target", async () => {
		const me = await player();
		const target = await rival({ coins: 10_400 });
		const { pending } = await raid(me);
		const crates = pending?.crates ?? [];
		const first = await pickFortuneCrate(me.id, 2, opts(T0));
		expect(first).toMatchObject({
			coins: crates[2],
			done: false,
			picksLeft: 2,
			revealed: null,
			spot: 2,
			totalCoins: crates[2],
		});
		expect(first.state.pending).toMatchObject({
			opened: [{ coins: crates[2], spot: 2 }],
		});
		await expect(pickFortuneCrate(me.id, 2, opts(T0))).rejects.toMatchObject({
			code: "CRATE_OPENED",
			status: 409,
		});
		await pickFortuneCrate(me.id, 0, opts(T0));
		const last = await pickFortuneCrate(me.id, 3, opts(T0));
		const taken = (crates[2] ?? 0) + (crates[0] ?? 0) + (crates[3] ?? 0);
		expect(last).toMatchObject({ done: true, picksLeft: 0, totalCoins: taken });
		expect(last.revealed).toEqual(
			crates.map((coins, spot) => ({ coins, spot }))
		);
		expect(last.state.pending).toBeNull();
		expect(last.state.coins).toBe(taken);
		const after = await boardOf(target.userId);
		expect(after?.coins).toBe(10_400 - taken);
		expect(after?.hitsUnread).toBe(1);
		const [hit] = await hitsOn(target.userId);
		expect(hit).toMatchObject({ coinsLost: taken, kind: "raid" });
		await expect(pickFortuneCrate(me.id, 1, opts(T0))).rejects.toMatchObject({
			code: "NO_PENDING_RAID",
			status: 409,
		});
	});

	test("a raid nobody finished closes with what was opened", async () => {
		const me = await player();
		const target = await rival({ coins: 10_400 });
		const { pending } = await raid(me);
		const opened = (await pickFortuneCrate(me.id, 1, opts(T0))).coins;
		expect(pending?.crates[1]).toBe(opened);
		const late = at(FORTUNE_RULES.pendingMs + MIN);
		const state = await getFortune(me.id, opts(late));
		expect(state.pending).toBeNull();
		expect(state.coins).toBe(opened);
		expect((await boardOf(target.userId))?.coins).toBe(10_400 - opened);
		expect((await hitsOn(target.userId))[0]?.coinsLost).toBe(opened);
	});

	test("a raid on a deleted account ends at once and the next spin goes through", async () => {
		const me = await player();
		const target = await rival({ coins: 10_400 });
		await raid(me);
		const opened = (await pickFortuneCrate(me.id, 1, opts(T0))).coins;
		// While the target is there, the raid waits for its picks.
		expect((await getFortune(me.id, opts(at(MIN)))).pending?.kind).toBe("raid");
		await FortuneBoardModel.deleteOne({ userId: target.userId });
		const spun = await spinFortune(me.id, 1, opts(at(MIN), rolls(BLANK)));
		expect(spun.outcome).toEqual({ kind: "none" });
		expect(spun.state.pending).toBeNull();
		expect(spun.state.coins).toBe(opened);
		expect((await boardOf(me.userId))?.pending).toBeNull();
	});
});

describe("other players", () => {
	test("the leaderboard ranks players who spun by stars, then by age", async () => {
		const a = await rival({ landmarks: built(3, 3, 3, 0, 0) });
		const b = await rival();
		const c = await rival({ landmarks: built(1, 0, 0, 0, 0), mapIndex: 1 });
		const tie = await rival();
		const idle = await player();
		await setBoard(idle, { landmarks: built(3, 3, 3, 3, 3) });
		const board = await fortuneLeaderboard(b.id);
		expect(board.rows.map((r) => [r.rank, r.player.steamId, r.stars])).toEqual([
			[1, c.steamId, 16],
			[2, a.steamId, 9],
			[3, b.steamId, 3],
			[4, tie.steamId, 3],
		]);
		expect(board.rows[0]?.mapId).toBe("well");
		expect(board.me).toEqual({ rank: 3, stars: 3 });
		expect((await fortuneLeaderboard(tie.id)).me).toEqual({
			rank: 4,
			stars: 3,
		});
		expect((await fortuneLeaderboard(idle.id)).me).toBeNull();
		for (const row of board.rows) {
			expect(Object.keys(row.player).sort()).toEqual(CARD_KEYS);
		}
		const json = JSON.stringify(board);
		expect(json).not.toContain(a.id);
		expect(json).not.toContain("tradeUrl");
	});

	test("another player's map, only for players who spun", async () => {
		const a = await rival({ landmarks: built(3, 2, 0, 0, 0) });
		const view = await fortunePlayerView(a.steamId);
		expect(view.map.mapId).toBe("2fort");
		expect(view.map.landmarks.map((l) => l.stage)).toEqual([3, 2, 0, 0, 0]);
		expect(Object.keys(view.player).sort()).toEqual(CARD_KEYS);
		const idle = await player();
		await setBoard(idle);
		const never = await player();
		await Promise.all(
			[idle.steamId, never.steamId].map((steamId) =>
				expect(fortunePlayerView(steamId)).rejects.toMatchObject({
					code: "PLAYER_NOT_FOUND",
					status: 404,
				})
			)
		);
	});
});
