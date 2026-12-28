/// <reference types="bun" />
// Daily Games at the services with a fixed clock: one coin and stamp a UTC
// day, the weekly bonus, one open play that carries on, each play paid once
// (again, and at once), nothing hidden in an answer, and that gems, XP and
// items land where the ledgers and the inventory say.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	BONUS_ONE_IN,
	WEEKLY_BONUS,
} from "@hype/contracts/daily-games/rewards";
import type {
	GameMove,
	PlayResponse,
	PlayView,
} from "@hype/contracts/daily-games/types";
import {
	BanModel,
	DailyGamePlayModel,
	ItemHistoryModel,
	StoreItemModel,
} from "@hype/db";

import { race, setupTestDb } from "../commerce/test-helpers";
import type { DailyPlayer } from "./account";
import { claimDailyCoin } from "./claim";
import { newSeed, streamsFrom, WEEKLY_STREAM } from "./deal";
import { moveDailyPlay, startDailyPlay } from "./plays";
import { dailyGamesPage, dailyGamesState } from "./state";
import {
	holdings,
	makeCatalogue,
	makePlayer,
	perfectPicks,
	seedWhere,
} from "./testing";

setupTestDb("daily-games");

const NOW = new Date("2026-12-02T10:00:00.000Z");
const TODAY = "2026-12-02";
const TOMORROW = new Date("2026-12-03T00:00:00.000Z");
const SIX_STAMPS = ["20", "21", "22", "23", "24", "25"].map(
	(day) => `2026-11-${day}`
);
const RICH = { coins: 3, lastClaimDay: TODAY, stamps: [TODAY] };

/** The reward stream draws the gems first, then the pack. */
const rollsPack = (seed: string) => {
	const rng = streamsFrom(seed)(1);
	rng();
	return rng() < 1 / BONUS_ONE_IN.expPack;
};

let packId = "";
let hatId = "";

const transient = (error: unknown) =>
	Boolean(
		(error as { hasErrorLabel?: (label: string) => boolean }).hasErrorLabel?.(
			"TransientTransactionError"
		)
	);
const codes = (failed: unknown[]) =>
	failed
		.filter((error) => !transient(error))
		.map((error) => (error as { code?: string }).code);

/** Sends `move` for the turn `play` shows. */
const move = (
	player: DailyPlayer,
	play: PlayView,
	choice: GameMove
): Promise<PlayResponse> =>
	moveDailyPlay(player, play.id, { ...choice, turn: play.turn }, { now: NOW });

beforeEach(async () => {
	await StoreItemModel.deleteMany({});
	({ hatId, packId } = await makeCatalogue());
});

describe("the daily coin", () => {
	test("a new player gets one coin and one stamp, once a UTC day", async () => {
		const player = await makePlayer();
		const before = await dailyGamesState(player, NOW);
		expect(before).toMatchObject({ claimedToday: false, coins: 0 });
		expect((await holdings(player)).account).toBeNull();
		const { state, weeklyBonus } = await claimDailyCoin(player, { now: NOW });
		expect(weeklyBonus).toBeNull();
		expect(state).toMatchObject({
			claimedToday: true,
			coins: 1,
			daysInRow: 1,
			nextResetAt: "2026-12-03T00:00:00.000Z",
			week: { completed: 0, stamps: [TODAY] },
		});
		await expect(claimDailyCoin(player, { now: NOW })).rejects.toMatchObject({
			code: "ALREADY_CLAIMED",
			status: 409,
		});
		const next = await claimDailyCoin(player, { now: TOMORROW });
		expect(next.state).toMatchObject({ coins: 2, daysInRow: 2 });
		// A skipped day ends the run before the next claim.
		const later = new Date(TOMORROW.getTime() + 2 * 86_400_000);
		await expect(dailyGamesState(player, later)).resolves.toMatchObject({
			daysInRow: 0,
			missedDays: 1,
		});
	});

	test("eight claims at once give one coin", async () => {
		const player = await makePlayer();
		const { failed, ok } = await race(8, () =>
			claimDailyCoin(player, { now: NOW })
		);
		expect(ok).toHaveLength(1);
		expect(codes(failed).every((code) => code === "ALREADY_CLAIMED")).toBe(
			true
		);
		expect((await holdings(player)).account).toMatchObject({
			coins: 1,
			stamps: [TODAY],
		});
	});

	test("a full pocket refuses the coin and keeps the stamps", async () => {
		const player = await makePlayer({ coins: 3, stamps: SIX_STAMPS });
		await expect(claimDailyCoin(player, { now: NOW })).rejects.toMatchObject({
			code: "POCKET_FULL",
		});
		const { account, gems } = await holdings(player);
		expect(account?.stamps).toEqual(SIX_STAMPS);
		expect(gems).toHaveLength(0);
	});

	test("a banned player gets no coin and starts no play", async () => {
		const player = await makePlayer(RICH);
		await BanModel.create({
			lengthSeconds: 0,
			permanent: true,
			reason: "test",
			steamId: player.steamId,
		});
		await expect(claimDailyCoin(player, { now: NOW })).rejects.toMatchObject({
			code: "BANNED",
			status: 403,
		});
		await expect(
			startDailyPlay(player, "supply-drop", { now: NOW })
		).rejects.toMatchObject({ code: "BANNED" });
	});
});

describe("the weekly bonus", () => {
	const almost = { lastClaimDay: "2026-11-25", stamps: SIX_STAMPS };

	test("the 7th stamp pays gems, XP and an EXP Pack with their history", async () => {
		const player = await makePlayer(almost);
		const seed = seedWhere(
			(s) => streamsFrom(s)(WEEKLY_STREAM)() >= 1 / WEEKLY_BONUS.cosmeticOneIn
		);
		const { state, weeklyBonus } = await claimDailyCoin(player, {
			now: NOW,
			seed,
		});
		expect(weeklyBonus).toMatchObject([
			{ amount: WEEKLY_BONUS.gems, kind: "gems" },
			{ amount: WEEKLY_BONUS.xp, kind: "xp" },
			{ item: { id: packId }, kind: "item" },
		]);
		expect(state.week).toMatchObject({ completed: 1 });
		expect(state.week.stamps).toHaveLength(7);
		const held = await holdings(player);
		expect(held.balances).toEqual({
			gems: WEEKLY_BONUS.gems,
			xp: WEEKLY_BONUS.xp,
		});
		expect(state.balances).toEqual(held.balances);
		expect(held.gems).toHaveLength(1);
		expect(held.gems[0]).toMatchObject({
			currency: "gems",
			reason: "daily-games.week",
			refId: String(held.account?._id),
			refType: "DailyGamesAccount",
		});
		expect(held.xp[0]).toMatchObject({ reason: "daily-games.week" });
		expect(held.items.map((row) => String(row.itemId))).toEqual([packId]);
		expect(weeklyBonus?.[2]).toMatchObject({
			item: { copyId: String(held.items[0]?._id) },
		});
		const history = await ItemHistoryModel.findOne({
			rowId: held.items[0]?._id,
		}).lean();
		expect(history).toMatchObject({
			earned: { kind: "daily-games" },
			event: "created",
			origin: "reward",
			refType: "DailyGamesAccount",
		});
	});

	test("a lucky seed also pays a cosmetic from the catalogue, never a retired one", async () => {
		const player = await makePlayer(almost);
		const seed = seedWhere(
			(s) => streamsFrom(s)(WEEKLY_STREAM)() < 1 / WEEKLY_BONUS.cosmeticOneIn
		);
		await claimDailyCoin(player, { now: NOW, seed });
		const { items } = await holdings(player);
		expect(items.map((row) => String(row.itemId)).sort()).toEqual(
			[hatId, packId].sort()
		);
	});

	test("eight claims at once pay it once", async () => {
		const player = await makePlayer(almost);
		const { ok } = await race(8, () => claimDailyCoin(player, { now: NOW }));
		expect(ok).toHaveLength(1);
		const held = await holdings(player);
		expect(held.balances.gems).toBe(WEEKLY_BONUS.gems);
		expect(held.gems).toHaveLength(1);
		expect(held.xp).toHaveLength(1);
	});
});

describe("a play", () => {
	test("takes the coin at the start and pays once at the last choice", async () => {
		const player = await makePlayer(RICH);
		const started = await startDailyPlay(player, "supply-drop", { now: NOW });
		expect(started.state).toMatchObject({
			balances: { gems: 0, xp: 0 },
			coins: 2,
			openPlay: { game: "supply-drop", id: started.play.id, turn: 0 },
		});
		expect(started.play.board).toEqual({
			crates: [null, null, null],
			picked: null,
		});
		const { play, state } = await move(player, started.play, { crate: 0 });
		expect(play.done).toBe(true);
		expect(state.openPlay).toBeNull();
		expect(state.games[0]).toEqual({
			id: "supply-drop",
			playedToday: play.result,
		});
		const held = await holdings(player);
		const paid = play.result?.rewards ?? [];
		expect(paid[0]).toEqual({ amount: held.balances.gems, kind: "gems" });
		expect(paid[1]).toEqual({ amount: held.balances.xp, kind: "xp" });
		expect(held.balances.gems).toBeGreaterThan(0);
		expect(held.gems).toHaveLength(1);
		expect(held.gems[0]).toMatchObject({
			reason: "daily-games.play",
			refId: started.play.id,
			refType: "DailyGamePlay",
		});
		expect(held.plays).toHaveLength(1);
		expect(held.plays[0]).toMatchObject({ day: TODAY, open: false });
		await expect(
			moveDailyPlay(
				player,
				play.id,
				{ crate: 1, turn: play.turn },
				{ now: NOW }
			)
		).rejects.toMatchObject({ code: "PLAY_OVER" });
		expect((await holdings(player)).gems).toHaveLength(1);
	});

	test("an EXP Pack from the roll lands in the inventory", async () => {
		const player = await makePlayer(RICH);
		const seed = seedWhere(rollsPack);
		const { play } = await startDailyPlay(player, "supply-drop", {
			now: NOW,
			seed,
		});
		const done = await move(player, play, { crate: 2 });
		const { items } = await holdings(player);
		const pack = items.find((row) => String(row.itemId) === packId);
		expect(pack).toBeDefined();
		expect(done.play.result?.rewards[2]).toMatchObject({
			item: { copyId: String(pack?._id), id: packId },
			kind: "item",
		});
		// The same copy after a reload, from the stored play.
		expect(done.state.games[0]?.playedToday).toEqual(done.play.result);
	});

	test("eight starts at once take one coin and make one play", async () => {
		const player = await makePlayer(RICH);
		const games = ["supply-drop", "payload-push"] as const;
		const { failed, ok } = await race(8, (i) =>
			startDailyPlay(player, games[i % 2] ?? "supply-drop", { now: NOW })
		);
		expect(ok).toHaveLength(1);
		expect(
			codes(failed).every(
				(code) => code === "PLAY_OPEN" || code === "DAILY_GAMES_BUSY"
			)
		).toBe(true);
		const { account, plays } = await holdings(player);
		expect(account?.coins).toBe(2);
		expect(plays).toHaveLength(1);
	});

	test("eight last choices at once pay once", async () => {
		const player = await makePlayer(RICH);
		const { play } = await startDailyPlay(player, "supply-drop", { now: NOW });
		const { failed, ok } = await race(8, (i) =>
			move(player, play, { crate: i % 3 })
		);
		expect(ok).toHaveLength(1);
		expect(
			codes(failed).every(
				(code) => code === "PLAY_OVER" || code === "DAILY_GAMES_BUSY"
			)
		).toBe(true);
		const held = await holdings(player);
		expect(held.gems).toHaveLength(1);
		expect(held.xp).toHaveLength(1);
		expect(held.plays[0]?.moves).toHaveLength(1);
	});

	test("a choice sent twice is not used for the next turn", async () => {
		const player = await makePlayer(RICH);
		const { play } = await startDailyPlay(player, "locker-match", {
			now: NOW,
		});
		await move(player, play, { locker: 0 });
		await expect(move(player, play, { locker: 1 })).rejects.toMatchObject({
			code: "DAILY_GAMES_BUSY",
		});
		const state = await dailyGamesState(player, NOW);
		expect(state.openPlay).toMatchObject({ board: { open: 0 }, turn: 1 });
	});

	test("refuses a second open play, the same game twice, and no coin", async () => {
		const player = await makePlayer({ ...RICH, coins: 2 });
		const { play } = await startDailyPlay(player, "supply-drop", { now: NOW });
		await expect(
			startDailyPlay(player, "payload-push", { now: NOW })
		).rejects.toMatchObject({ code: "PLAY_OPEN" });
		await move(player, play, { crate: 0 });
		await expect(
			startDailyPlay(player, "supply-drop", { now: NOW })
		).rejects.toMatchObject({ code: "PLAYED_TODAY" });
		await startDailyPlay(player, "supply-drop", { now: TOMORROW });
		expect((await holdings(player)).account?.coins).toBe(0);
		const poor = await makePlayer();
		await expect(
			startDailyPlay(poor, "locker-match", { now: NOW })
		).rejects.toMatchObject({ code: "NO_DAILY_COIN" });
	});

	test("a choice of another game, or a play of another player, changes nothing", async () => {
		const player = await makePlayer(RICH);
		const other = await makePlayer(RICH);
		const { play } = await startDailyPlay(player, "payload-push", {
			now: NOW,
		});
		await expect(move(player, play, { crate: 0 })).rejects.toMatchObject({
			code: "MOVE_NOT_ALLOWED",
		});
		await expect(move(other, play, { guess: "lower" })).rejects.toMatchObject({
			code: "PLAY_NOT_FOUND",
			status: 404,
		});
		expect((await holdings(player)).plays[0]?.moves).toHaveLength(0);
	});
});

describe("what a player can see", () => {
	test("an open play survives a reload and the next day, and still pays", async () => {
		const player = await makePlayer(RICH);
		const seed = newSeed();
		const picks = perfectPicks(seed);
		let { play } = await startDailyPlay(player, "locker-match", {
			now: NOW,
			seed,
		});
		for (const locker of picks.slice(0, 3)) {
			// biome-ignore lint/performance/noAwaitInLoops: one choice after the other
			({ play } = await move(player, play, { locker }));
		}
		const reloaded = await dailyGamesState(player, TOMORROW);
		expect(reloaded.openPlay).toEqual(play);
		expect(play).toMatchObject({ board: { pairs: 1 }, done: false, turn: 3 });
		for (const locker of picks.slice(3)) {
			// biome-ignore lint/performance/noAwaitInLoops: one choice after the other
			({ play } = await move(player, play, { locker }));
		}
		expect(play.result?.outcome).toBe(4);
		// It was yesterday's play: today's three games are all still free.
		const after = await dailyGamesState(player, TOMORROW);
		expect(after.openPlay).toBeNull();
		expect(after.games.every((game) => game.playedToday === null)).toBe(true);
	});

	test("no answer holds the seed or anything the player has not seen", async () => {
		const player = await makePlayer(RICH);
		const seed = newSeed();
		const { play, state } = await startDailyPlay(player, "locker-match", {
			now: NOW,
			seed,
		});
		const first = await move(player, play, { locker: 3 });
		expect(first.play.result).toBeNull();
		if (first.play.game === "locker-match") {
			const seen = first.play.board.lockers.filter((kind) => kind !== null);
			expect(seen).toHaveLength(1);
		}
		const page = await dailyGamesPage(player, NOW);
		const text = JSON.stringify([play, state, first, page]);
		expect(text).not.toContain(seed);
		expect(text).not.toContain("seed");
		const row = await DailyGamePlayModel.findOne({ _id: play.id }).lean();
		expect(row).not.toHaveProperty("seed");
	});

	test("a visitor sees the weekly bonus and no state", async () => {
		const page = await dailyGamesPage(null, NOW);
		expect(page.state).toBeNull();
		expect(page.weeklyBonus).toMatchObject([
			{ amount: WEEKLY_BONUS.gems, kind: "gems" },
			{ amount: WEEKLY_BONUS.xp, kind: "xp" },
			{ item: { id: packId }, kind: "item" },
		]);
	});

	test("every play gets a seed of its own", () => {
		expect(new Set(Array.from({ length: 50 }, newSeed)).size).toBe(50);
		const seed = newSeed();
		const [a, b] = [streamsFrom(seed)(0), streamsFrom(seed)(0)];
		expect([a(), a(), a()]).toEqual([b(), b(), b()]);
		expect(streamsFrom(seed)(1)()).not.toBe(streamsFrom(seed)(0)());
	});
});
