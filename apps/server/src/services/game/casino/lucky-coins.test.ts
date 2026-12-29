// The in-game games are played with Lucky Coins only (#1770): the jackpot, the
// duels and Towers work while credit stakes are closed, both sides put in the
// same coins, the winner gets every coin, and nobody's credits move except for
// what a Towers run pays.
import {
	afterAll,
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { GameTowerRunModel, LedgerEntryModel } from "@hype/db";
import {
	type DuelAcceptResult,
	type DuelCancelResult,
	type DuelCreateResult,
	type JackpotCurrent,
	type JackpotDepositResult,
	type JackpotDrawResult,
	type MapEndResult,
	TOWERS_PAY,
	type TowersCashoutResult,
	type TowersDifficulty,
	type TowersStartResult,
	type TowersStepResult,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { setValueStakesForTests } from "../../../lib/value-stakes";
import { ensureOpenLottery, resetLuckyCoins } from "../../casino/lottery";
import { bumpWindowCount, DAY_MS, windowStart } from "../core/rate-windows";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { credits, join, luckycoins, ok, run } from "./casino-test-helpers";
import { P2P_DAILY_LOSS_COINS } from "./common";
import { rowBombs } from "./towers";

const A = "76561198000004321";
const B = "76561198000000001";
const POOR = { code: "NOT_ENOUGH_LUCKY_COINS", status: "rejected" };
const LIMIT = { code: "P2P_DAILY_LIMIT", status: "rejected" };

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests(["GameDuel", "GameJackpotRound", "GameTowerRun"]);
}, 120_000);
beforeEach(async () => {
	await clearGameDb();
	setValueStakesForTests(false);
});
afterAll(() => setValueStakesForTests(true));

/** Nobody's credits moved and both still hold the 200 coins they came with. */
async function expectOnlyMoved(): Promise<void> {
	expect(await credits(A)).toBe(100_000);
	expect(await credits(B)).toBe(100_000);
	expect((await luckycoins(A)) + (await luckycoins(B))).toBe(200);
}

const deposit = (sim: SimServer, steamId: string, coins: number) =>
	run(sim, "casino.jackpot.deposit", steamId, { coins, roundId: "round-lc" });

test("jackpot: coins go in, the winner gets the whole pot once", async () => {
	const sim = await createSimServer(app);
	await join(sim, [A, B]);
	expect(ok<JackpotDepositResult>(await deposit(sim, A, 30))).toMatchObject({
		balanceCoins: 70,
		depositCoins: 30,
		totalCents: 0,
		totalCoins: 30,
	});
	expect(await deposit(sim, B, 101)).toMatchObject(POOR);
	expect(ok<JackpotDepositResult>(await deposit(sim, B, 10))).toMatchObject({
		chanceBp: 2500,
		entrants: 2,
		totalCoins: 40,
	});
	const current = (await (
		await sim.request("GET", "/casino/jackpot/current")
	).json()) as JackpotCurrent;
	expect(current.round).toMatchObject({ totalCents: 0, totalCoins: 40 });
	expect(current.round?.entries.map((e) => e.coins)).toEqual([30, 10]);

	const draw = ok<JackpotDrawResult>(
		await run(
			sim,
			"casino.jackpot.draw",
			null,
			{ roundId: "round-lc" },
			{ duplicate: true }
		)
	);
	const won = draw.winnerSteamId === A ? 30 : 10;
	expect(draw).toMatchObject({
		chanceBp: won === 30 ? 7500 : 2500,
		totalCoins: 40,
		winnerDepositCoins: won,
	});
	expect(await luckycoins(draw.winnerSteamId)).toBe(100 - won + 40);
	await expectOnlyMoved();
});

test("jackpot: exactly one kind of deposit, and never two kinds in a round", async () => {
	const sim = await createSimServer(app);
	await join(sim, [A, B]);
	const invalid = { code: "INVALID_PAYLOAD", status: "rejected" };
	for (const payload of [
		{},
		{ amountCents: 100, coins: 5 },
		{ coins: 0 },
		{ coins: 1.5 },
		{ coins: 100_001 },
	]) {
		expect(
			// biome-ignore lint/performance/noAwaitInLoops: one event at a time
			await run(sim, "casino.jackpot.deposit", A, {
				...payload,
				roundId: "round-lc",
			})
		).toMatchObject(invalid);
	}
	ok(await deposit(sim, A, 5));
	setValueStakesForTests(true);
	expect(
		await run(sim, "casino.jackpot.deposit", B, {
			amountCents: 100,
			roundId: "round-lc",
		})
	).toMatchObject({ code: "ROUND_CLOSED", status: "rejected" });
	expect(await credits(B)).toBe(100_000);
});

const challenge = (sim: SimServer, choice: string, stakeCoins: number) =>
	run(sim, "casino.duel.create", A, {
		choice,
		game: "rps",
		opponentSteamId: B,
		stakeCoins,
	});
const answer = (sim: SimServer, choice: string, duelId: string) =>
	run(sim, "casino.duel.accept", B, { challengerSteamId: A, choice, duelId });

test("duel: the same coins from both, all to the winner; a draw gives them back", async () => {
	const sim = await createSimServer(app);
	await join(sim, [A, B]);
	const first = ok<DuelCreateResult>(await challenge(sim, "rock", 40));
	expect(first).toMatchObject({
		balanceCoins: 60,
		stakeCents: 0,
		stakeCoins: 40,
	});
	expect(
		ok<DuelAcceptResult>(await answer(sim, "paper", first.duelId))
	).toMatchObject({ outcome: "opponent", stakeCoins: 40, winnerSteamId: B });
	expect(await luckycoins(A)).toBe(60);
	expect(await luckycoins(B)).toBe(140);

	const second = ok<DuelCreateResult>(await challenge(sim, "rock", 60));
	ok(await answer(sim, "rock", second.duelId));
	expect(await luckycoins(A)).toBe(60);
	expect(await luckycoins(B)).toBe(140);

	// Turned down: the held coins come back, once.
	const third = ok<DuelCreateResult>(await challenge(sim, "rock", 60));
	expect(
		ok<DuelCancelResult>(
			await run(
				sim,
				"casino.duel.cancel",
				B,
				{ duelId: third.duelId, reason: "withdraw" },
				{ duplicate: true }
			)
		).refundedCoins
	).toBe(60);
	expect(await challenge(sim, "rock", 61)).toMatchObject(POOR);
	await expectOnlyMoved();
});

test("duel: an opponent without the coins cannot answer", async () => {
	const sim = await createSimServer(app);
	await join(sim, [A]);
	await join(sim, [B], { luckycoins: 5 });
	const duel = ok<DuelCreateResult>(await challenge(sim, "rock", 10));
	expect(await answer(sim, "paper", duel.duelId)).toMatchObject(POOR);
	expect(await luckycoins(A)).toBe(90);
	expect(await luckycoins(B)).toBe(5);
});

test("duel: the coins one player can lose in a day are capped", async () => {
	const sim = await createSimServer(app);
	await join(sim, [A], { luckycoins: P2P_DAILY_LOSS_COINS * 2 });
	await join(sim, [B], { luckycoins: P2P_DAILY_LOSS_COINS });
	const big = ok<DuelCreateResult>(
		await challenge(sim, "rock", P2P_DAILY_LOSS_COINS)
	);
	ok(await answer(sim, "paper", big.duelId));
	expect(await challenge(sim, "rock", 1)).toMatchObject(LIMIT);

	// Challenged by somebody else, the answer is no whatever they choose (#4594).
	const back = ok<DuelCreateResult>(
		await run(sim, "casino.duel.create", B, {
			choice: "rock",
			game: "rps",
			opponentSteamId: A,
			stakeCoins: 1,
		})
	);
	for (const choice of ["paper", "scissors", "rock"]) {
		expect(
			// biome-ignore lint/performance/noAwaitInLoops: one event at a time
			await run(sim, "casino.duel.accept", A, {
				challengerSteamId: B,
				choice,
				duelId: back.duelId,
			})
		).toMatchObject(LIMIT);
	}
	expect(await luckycoins(A)).toBe(P2P_DAILY_LOSS_COINS);
	expect(await luckycoins(B)).toBe(P2P_DAILY_LOSS_COINS * 2 - 1);
});

test("duel: a challenger who reached the limit since cannot win either (#4594)", async () => {
	const sim = await createSimServer(app);
	await join(sim, [A, B]);
	const duel = ok<DuelCreateResult>(await challenge(sim, "rock", 10));
	await bumpWindowCount(`p2p:coins:${A}`, windowStart(new Date(), DAY_MS), {
		amount: P2P_DAILY_LOSS_COINS,
		keepMs: 2 * DAY_MS,
	});
	expect(await answer(sim, "scissors", duel.duelId)).toMatchObject(LIMIT);
	expect(await answer(sim, "paper", duel.duelId)).toMatchObject(LIMIT);
	expect(await luckycoins(A)).toBe(90);
	expect(await luckycoins(B)).toBe(100);
});

const start = (sim: SimServer, difficulty: TowersDifficulty) =>
	run(sim, "casino.towers.start", A, { difficulty });

/** One step onto a safe staircase, or onto a bomb. */
async function step(sim: SimServer, runId: string, safe: boolean) {
	const doc = await GameTowerRunModel.findById(runId)
		.select("+serverSeed")
		.lean();
	if (!doc) {
		throw new Error("run not found");
	}
	const bombs = rowBombs(
		doc.difficulty as TowersDifficulty,
		doc.serverSeed,
		doc.clientSeed,
		doc.cleared
	);
	const column = [1, 2, 3].find((c) => bombs.includes(c) !== safe);
	return ok<TowersStepResult>(
		await run(sim, "casino.towers.step", A, { column, runId })
	);
}

test("towers: 15 coins a run, credits by the rows cleared", async () => {
	const sim = await createSimServer(app);
	await join(sim, [A]);
	const s1 = ok<TowersStartResult>(await start(sim, "easy"));
	expect(s1).toMatchObject({
		luckyCoins: 85,
		payouts: [...TOWERS_PAY.easy],
		stakeCents: 0,
		totalRows: TOWERS_PAY.easy.length,
	});
	await step(sim, s1.runId, true);
	await step(sim, s1.runId, true);
	const out = ok<TowersCashoutResult>(
		await run(
			sim,
			"casino.towers.cashout",
			A,
			{ runId: s1.runId },
			{ duplicate: true }
		)
	);
	expect(out).toMatchObject({
		payoutCents: TOWERS_PAY.easy[1],
		refundedCoins: 0,
	});
	expect(await credits(A)).toBe(100_000 + (TOWERS_PAY.easy[1] ?? 0));
	expect(await luckycoins(A)).toBe(85);

	// A bomb ends the run with nothing; the top row pays by itself.
	const s2 = ok<TowersStartResult>(await start(sim, "medium"));
	expect(await step(sim, s2.runId, false)).toMatchObject({
		payoutCents: 0,
		status: "lost",
	});
	const s3 = ok<TowersStartResult>(await start(sim, "hard"));
	let last: TowersStepResult | null = null;
	for (let row = 0; row < s3.totalRows; row += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: steps are sequential
		last = await step(sim, s3.runId, true);
	}
	expect(last).toMatchObject({
		payoutCents: TOWERS_PAY.hard.at(-1),
		status: "cashedOut",
	});
	expect(await luckycoins(A)).toBe(55);
});

test("towers: leaving before the first row, or starting again, gives the coins back", async () => {
	const sim = await createSimServer(app);
	await join(sim, [A], { luckycoins: 15 });
	const s1 = ok<TowersStartResult>(await start(sim, "easy"));
	expect(
		ok<TowersCashoutResult>(
			await run(sim, "casino.towers.cashout", A, { runId: s1.runId })
		)
	).toMatchObject({ payoutCents: 0, refundedCoins: 15 });
	ok(await start(sim, "easy"));
	expect(
		ok<TowersStartResult>(await start(sim, "hard")).replacedRefundCoins
	).toBe(15);
	expect(await luckycoins(A)).toBe(0);
	expect(await credits(A)).toBe(100_000);
});

test("the weekly reset takes no coins that are in an open game (#4541)", async () => {
	const sim = await createSimServer(app);
	await join(sim, [A, B]);
	ok(await deposit(sim, B, 20));
	ok(await challenge(sim, "rock", 25));
	ok(await start(sim, "easy"));
	const { _id } = await ensureOpenLottery();
	expect((await resetLuckyCoins(_id)).failed).toBe(0);
	expect(await luckycoins(A)).toBe(0);
	expect(await luckycoins(B)).toBe(0);

	const end = ok<MapEndResult>(
		await run(sim, "casino.mapEnd", null, { map: "pl_upward" })
	);
	expect(end.refundedCoins).toBe(60);
	// A later try of the same reset leaves them too.
	await resetLuckyCoins(_id);
	expect(await luckycoins(A)).toBe(40);
	expect(await luckycoins(B)).toBe(20);
});

test("map end gives every open coin back, once", async () => {
	const sim = await createSimServer(app);
	await join(sim, [A, B]);
	ok(await deposit(sim, B, 20));
	ok(await challenge(sim, "rock", 25));
	ok(await start(sim, "easy"));
	expect(await luckycoins(A)).toBe(60);
	const end = ok<MapEndResult>(
		await run(
			sim,
			"casino.mapEnd",
			null,
			{ map: "pl_upward" },
			{ duplicate: true }
		)
	);
	expect(end).toMatchObject({ refundedCents: 0, refundedCoins: 60 });
	expect(await luckycoins(A)).toBe(100);
	expect(await luckycoins(B)).toBe(100);
	await expectOnlyMoved();
	// Coins only move between the players of a game: no other ledger reason exists.
	const reasons: string[] = await LedgerEntryModel.distinct("reason", {
		currency: "luckycoins",
	});
	expect(reasons.every((r) => r.startsWith("game:casino."))).toBe(true);
});
