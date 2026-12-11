// Casino domain suite (ARCHITECTURE.md §14.1 "every domain"): every event type
// (applied, rejected paths, duplicate / lost-response / concurrent delivery),
// the map-end, disconnect and job refunds, the `bounty` section, budgets,
// capabilities and the read endpoints.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_casino?replicaSet=rs0 \
//      bun test src/services/game/casino
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	GameBountyModel,
	GameDuelModel,
	GameJackpotRoundModel,
	GameServerBudgetModel,
	GameServerModel,
	GameTargetRoundModel,
	GameTowerRunModel,
	LedgerEntryModel,
	ProfileModel,
} from "@hype/db";
import { hashSeed, pickWeighted, roll } from "@hype/db/lib/fair";
import {
	type BountiesTopPage,
	type BountyClaimResult,
	type DuelAcceptResult,
	type DuelCreateResult,
	type JackpotCurrent,
	type JackpotDepositResult,
	type JackpotDrawResult,
	type MapEndResult,
	type TargetWinResult,
	TOWERS_LUCKY_COINS,
	type TowersCashoutResult,
	type TowersStartResult,
	type TowersStepResult,
	towersMultiplier,
	towersPayout,
	towersRows,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { credits, IMM, join, luckycoins, ok, run } from "./casino-test-helpers";
import { expireCasinoEscrow } from "./lifecycle";
import { rowBombs } from "./towers";

const A = "76561198000004321";
const B = "76561198000000001";
const C = "76561198000000002";
const D = "76561198000000003";

let app: App;

// Cold runs build indexes and replica-set transactions; keep each test well clear of 5 s.
setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([
		"GameBounty",
		"GameDuel",
		"GameJackpotRound",
		"GameTargetRound",
		"GameTowerRun",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/* ---------------------------------- jackpot --------------------------------- */

describe("casino.jackpot", () => {
	test("deposit escrows, draw pays the weighted winner once (provably fair)", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		const dA = ok<JackpotDepositResult>(
			await run(sim, "casino.jackpot.deposit", A, {
				amountCents: 3000,
				roundId: "round-0001",
			})
		);
		expect(dA).toMatchObject({ entrants: 1, started: true, totalCents: 3000 });
		expect(dA.chanceBp).toBe(10_000);
		const dB = ok<JackpotDepositResult>(
			await run(sim, "casino.jackpot.deposit", B, {
				amountCents: 1000,
				roundId: "round-0001",
			})
		);
		expect(dB).toMatchObject({ chanceBp: 2500, entrants: 2, totalCents: 4000 });
		expect(await credits(A)).toBe(97_000);
		expect(await credits(B)).toBe(99_000);

		// Same deposit again (another event) → ALREADY_ENTERED.
		const again = await run(sim, "casino.jackpot.deposit", A, {
			amountCents: 10,
			roundId: "round-0001",
		});
		expect(again).toMatchObject({
			code: "ALREADY_ENTERED",
			status: "rejected",
		});

		const row = sim.emit(
			"casino.jackpot.draw",
			null,
			{ roundId: "round-0001" },
			IMM
		);
		const flushed = await sim.flush({ duplicate: true });
		const replies = flushed.responses.map((r) =>
			r.body?.results.find((x) => x.id === sim.eventId(row.seq))
		);
		expect(replies.map((r) => r?.status)).toEqual(["applied", "duplicate"]);
		const draw = replies[0]?.result as JackpotDrawResult;
		expect(replies[1]?.result).toEqual(draw);
		expect(draw.totalCents).toBe(4000);
		// The proof reproduces the winner.
		expect(hashSeed(draw.proof.serverSeed)).toBe(draw.proof.serverSeedHash);
		const entries = [
			{ cents: 3000, steamId: A },
			{ cents: 1000, steamId: B },
		];
		const expected = pickWeighted(
			entries,
			(e) => e.cents,
			roll(draw.proof.serverSeed, draw.proof.clientSeed, draw.proof.nonce)
		);
		expect(draw.winnerSteamId).toBe(expected.steamId);
		const winner = draw.winnerSteamId;
		const loser = winner === A ? B : A;
		expect(await credits(winner)).toBe((winner === A ? 97_000 : 99_000) + 4000);
		expect(await credits(loser)).toBe(loser === A ? 97_000 : 99_000);
		// p2p budget counts the loser's deposit only.
		const budget = await GameServerBudgetModel.findOne({
			serverId: sim.serverId,
		}).lean();
		expect(budget?.p2pTransfersCents).toBe(winner === A ? 1000 : 3000);

		const closed = await run(sim, "casino.jackpot.deposit", C, {
			amountCents: 100,
			roundId: "round-0001",
		});
		expect(closed).toMatchObject({ code: "ROUND_CLOSED", status: "rejected" });
	});

	test("draw needs two entrants; one open round per server; limits", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B], { credits: 600_000 });
		ok(
			await run(sim, "casino.jackpot.deposit", A, {
				amountCents: 500,
				roundId: "round-a",
			})
		);
		expect(
			await run(sim, "casino.jackpot.draw", null, { roundId: "round-a" })
		).toMatchObject({ code: "NOT_ENOUGH_ENTRANTS", status: "rejected" });
		expect(
			await run(sim, "casino.jackpot.deposit", B, {
				amountCents: 500,
				roundId: "round-b",
			})
		).toMatchObject({ code: "ROUND_MISMATCH", status: "rejected" });
		expect(
			await run(sim, "casino.jackpot.deposit", B, {
				amountCents: 500_001,
				roundId: "round-a",
			})
		).toMatchObject({ code: "INVALID_PAYLOAD", status: "rejected" });
		const res = await sim.request("GET", "/casino/jackpot/current");
		const current = (await res.json()) as JackpotCurrent;
		expect(current.round?.roundId).toBe("round-a");
		expect(current.round?.entries.map((e) => e.steamId)).toEqual([A]);
	});

	test("concurrent and lost-response delivery applies a deposit once", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		sim.emit(
			"casino.jackpot.deposit",
			A,
			{ amountCents: 700, roundId: "round-cc" },
			IMM
		);
		await sim.flush({ concurrent: 4 });
		await sim.flush({ dropResponse: true });
		expect(await credits(A)).toBe(99_300);
		const round = await GameJackpotRoundModel.findOne({
			roundId: "round-cc",
		}).lean();
		expect(round?.entries).toHaveLength(1);
		expect(round?.totalCents).toBe(700);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "game:casino.jackpot.deposit",
			})
		).toBe(1);
	});
});

/* ----------------------------------- duels ---------------------------------- */

describe("casino.duel", () => {
	test("coinflip: escrow, fair flip, winner takes both stakes", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		const created = ok<DuelCreateResult>(
			await run(sim, "casino.duel.create", A, {
				choice: "heads",
				game: "coinflip",
				opponentSteamId: B,
				stakeCents: 2500,
			})
		);
		expect(created.balanceCents).toBe(97_500);
		expect(
			await run(sim, "casino.duel.accept", B, {
				challengerSteamId: A,
				choice: "heads",
				duelId: created.duelId,
			})
		).toMatchObject({ code: "INVALID_CHOICE", status: "rejected" });
		expect(
			await run(sim, "casino.duel.accept", C, {
				challengerSteamId: A,
				choice: "tails",
				duelId: created.duelId,
			})
		).toMatchObject({ status: "rejected" });

		const row = sim.emit(
			"casino.duel.accept",
			B,
			{ challengerSteamId: A, choice: "tails", duelId: created.duelId },
			IMM
		);
		await sim.flush({ dropResponse: true });
		const res = await sim.flush();
		const r = res.results.get(sim.eventId(row.seq));
		expect(r?.status).toBe("duplicate");
		const settled = r?.result as DuelAcceptResult;
		expect(hashSeed(settled.proof?.serverSeed ?? "")).toBe(
			settled.proof?.serverSeedHash ?? "x"
		);
		const flip = Math.floor(
			roll(settled.proof?.serverSeed ?? "", created.duelId, 0) * 2
		);
		expect(settled.flip).toBe(flip === 0 ? "heads" : "tails");
		const winner = settled.flip === "heads" ? A : B;
		expect(settled.winnerSteamId).toBe(winner);
		expect(settled.outcome).toBe(winner === A ? "challenger" : "opponent");
		expect(await credits(winner)).toBe(102_500);
		expect(await credits(winner === A ? B : A)).toBe(97_500);
		const budget = await GameServerBudgetModel.findOne({
			serverId: sim.serverId,
		}).lean();
		expect(budget?.p2pTransfersCents).toBe(2500);
		expect(
			await run(sim, "casino.duel.accept", B, {
				challengerSteamId: A,
				choice: "tails",
				duelId: created.duelId,
			})
		).toMatchObject({ code: "DUEL_CLOSED", status: "rejected" });
	});

	test("rps: sealed choices settle; a draw refunds both", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		const d1 = ok<DuelCreateResult>(
			await run(sim, "casino.duel.create", A, {
				choice: "rock",
				claimedChoice: "paper",
				game: "rps",
				opponentSteamId: B,
				stakeCents: 1000,
			})
		);
		expect(d1.claimedChoice).toBe("paper");
		const won = ok<DuelAcceptResult>(
			await run(sim, "casino.duel.accept", B, {
				challengerSteamId: A,
				choice: "paper",
				duelId: d1.duelId,
			})
		);
		expect(won).toMatchObject({
			challengerChoice: "rock",
			outcome: "opponent",
			proof: null,
			winnerSteamId: B,
		});
		expect(await credits(A)).toBe(99_000);
		expect(await credits(B)).toBe(101_000);

		const d2 = ok<DuelCreateResult>(
			await run(sim, "casino.duel.create", A, {
				choice: "scissors",
				game: "rps",
				opponentSteamId: B,
				stakeCents: 500,
			})
		);
		const draw = ok<DuelAcceptResult>(
			await run(sim, "casino.duel.accept", B, {
				challengerSteamId: A,
				choice: "scissors",
				duelId: d2.duelId,
			})
		);
		expect(draw.outcome).toBe("draw");
		expect(draw.winnerSteamId).toBeNull();
		expect(await credits(A)).toBe(99_000);
		expect(await credits(B)).toBe(101_000);
	});

	test("rules: self, absent opponent, busy, expiry, cancel refund", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B, C]);
		expect(
			await run(sim, "casino.duel.create", A, {
				choice: "heads",
				game: "coinflip",
				opponentSteamId: A,
				stakeCents: 100,
			})
		).toMatchObject({ code: "CANNOT_TARGET_SELF", status: "rejected" });
		expect(
			await run(sim, "casino.duel.create", A, {
				choice: "heads",
				game: "coinflip",
				opponentSteamId: D,
				stakeCents: 100,
			})
		).toMatchObject({ code: "NOT_PRESENT", status: "rejected" });
		expect(
			await run(sim, "casino.duel.create", A, {
				choice: "rock",
				game: "coinflip",
				opponentSteamId: B,
				stakeCents: 100,
			})
		).toMatchObject({ code: "INVALID_PAYLOAD", status: "rejected" });
		const d = ok<DuelCreateResult>(
			await run(sim, "casino.duel.create", A, {
				choice: "heads",
				game: "coinflip",
				opponentSteamId: B,
				stakeCents: 4000,
			})
		);
		expect(
			await run(sim, "casino.duel.create", C, {
				choice: "heads",
				game: "coinflip",
				opponentSteamId: B,
				stakeCents: 100,
			})
		).toMatchObject({ code: "OPPONENT_BUSY", status: "rejected" });
		expect(
			await run(sim, "casino.duel.create", A, {
				choice: "heads",
				game: "coinflip",
				opponentSteamId: C,
				stakeCents: 100,
			})
		).toMatchObject({ code: "ALREADY_IN_DUEL", status: "rejected" });

		// An accept 60 s after the challenge is too late.
		const late = sim.emit(
			"casino.duel.accept",
			B,
			{ challengerSteamId: A, choice: "tails", duelId: d.duelId },
			{ immediate: true, occurredAt: sim.now() + 60 }
		);
		const lateRes = await sim.flush();
		expect(lateRes.results.get(sim.eventId(late.seq))).toMatchObject({
			code: "DUEL_EXPIRED",
			status: "rejected",
		});

		const cancel = ok<{ refundedCents: number }>(
			await run(
				sim,
				"casino.duel.cancel",
				B,
				{ duelId: d.duelId, reason: "withdraw" },
				{ duplicate: true }
			)
		);
		expect(cancel.refundedCents).toBe(4000);
		expect(await credits(A)).toBe(100_000);
		expect(
			await run(sim, "casino.duel.cancel", C, {
				duelId: d.duelId,
				reason: "cancelled",
			})
		).toMatchObject({ code: "NOT_PARTICIPANT", status: "rejected" });
	});
});

/* ----------------------------------- towers --------------------------------- */

async function bombsOf(runId: string, row: number): Promise<number[]> {
	const r = await GameTowerRunModel.findById(runId)
		.select("+serverSeed")
		.lean();
	if (!r) {
		throw new Error("run not found");
	}
	return rowBombs(
		r.difficulty as "easy" | "medium" | "hard",
		r.serverSeed,
		r.clientSeed,
		row
	);
}

async function safeColumn(runId: string, row: number, columns: number) {
	const bombs = await bombsOf(runId, row);
	return [1, 2, 3].slice(0, columns).find((c) => !bombs.includes(c)) ?? 1;
}

describe("casino.towers", () => {
	test("start debits stake + 15 lucky coins; steps and cash-out pay the ladder", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const start = ok<TowersStartResult>(
			await run(sim, "casino.towers.start", A, {
				difficulty: "easy",
				stakeCents: 500,
			})
		);
		expect(start.totalRows).toBe(towersRows("easy", 500));
		expect(start.totalRows).toBe(10);
		expect(start.luckyCoins).toBe(100 - TOWERS_LUCKY_COINS);
		expect(await credits(A)).toBe(99_500);
		expect(await luckycoins(A)).toBe(85);

		for (let row = 0; row < 2; row += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: steps are sequential
			const column = await safeColumn(start.runId, row, 3);
			const step = ok<TowersStepResult>(
				await run(sim, "casino.towers.step", A, { column, runId: start.runId })
			);
			expect(step).toMatchObject({
				cleared: row + 1,
				safe: true,
				status: "active",
			});
			expect(step.layout).toBeNull();
		}
		const out = ok<TowersCashoutResult>(
			await run(
				sim,
				"casino.towers.cashout",
				A,
				{ runId: start.runId },
				{ duplicate: true }
			)
		);
		expect(out.multiplier).toBe(towersMultiplier("easy", 2));
		expect(out.payoutCents).toBe(towersPayout(500, 14));
		expect(out.payoutCents).toBe(700);
		expect(out.layout).toHaveLength(10);
		expect(await credits(A)).toBe(99_500 + 700);
		const budget = await GameServerBudgetModel.findOne({
			serverId: sim.serverId,
		}).lean();
		expect(budget?.creditsOutCents).toBe(200);
		expect(
			await run(sim, "casino.towers.step", A, { column: 1, runId: start.runId })
		).toMatchObject({ code: "RUN_NOT_ACTIVE", status: "rejected" });
	});

	test("a bomb loses the stake; hard has one safe staircase; top cashes out", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const s1 = ok<TowersStartResult>(
			await run(sim, "casino.towers.start", A, {
				difficulty: "hard",
				stakeCents: 10_000,
			})
		);
		expect(s1.totalRows).toBe(3);
		const bombs = await bombsOf(s1.runId, 0);
		expect(bombs).toHaveLength(2);
		const lost = ok<TowersStepResult>(
			await run(sim, "casino.towers.step", A, {
				column: bombs[0],
				runId: s1.runId,
			})
		);
		expect(lost).toMatchObject({ payoutCents: 0, safe: false, status: "lost" });
		expect(lost.layout?.[0]?.bombs).toEqual(bombs);
		expect(await credits(A)).toBe(90_000);

		const s2 = ok<TowersStartResult>(
			await run(sim, "casino.towers.start", A, {
				difficulty: "medium",
				stakeCents: 10_000,
			})
		);
		expect(s2.totalRows).toBe(3);
		expect(
			await run(sim, "casino.towers.step", A, { column: 3, runId: s2.runId })
		).toMatchObject({ code: "INVALID_COLUMN", status: "rejected" });
		let last: TowersStepResult | null = null;
		for (let row = 0; row < 3; row += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: steps are sequential
			const column = await safeColumn(s2.runId, row, 2);
			last = ok<TowersStepResult>(
				await run(sim, "casino.towers.step", A, { column, runId: s2.runId })
			);
		}
		expect(last?.status).toBe("cashedOut");
		expect(last?.payoutCents).toBe(towersPayout(10_000, 19));
		expect(await credits(A)).toBe(80_000 + 19_000);
	});

	test("lucky coins are required; starting again refunds the previous stake", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A], { luckycoins: 20 });
		const s1 = ok<TowersStartResult>(
			await run(sim, "casino.towers.start", A, {
				difficulty: "easy",
				stakeCents: 1000,
			})
		);
		expect(
			await run(sim, "casino.towers.start", A, {
				difficulty: "easy",
				stakeCents: 1000,
			})
		).toMatchObject({ code: "NOT_ENOUGH_LUCKY_COINS", status: "rejected" });
		await ProfileModel.updateOne({ steamId: A }, { $set: { luckycoins: 15 } });
		const s2 = ok<TowersStartResult>(
			await run(sim, "casino.towers.start", A, {
				difficulty: "easy",
				stakeCents: 200,
			})
		);
		expect(s2.replacedRefundCents).toBe(1000);
		expect(await credits(A)).toBe(100_000 - 200);
		const old = await GameTowerRunModel.findById(s1.runId).lean();
		expect(old?.status).toBe("refunded");
	});
});

/* ---------------------------------- bounties -------------------------------- */

describe("casino.bounty", () => {
	test("place escrows, the killer claims every open bounty once", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B, C]);
		const p1 = ok<{ targetOpenCents: number }>(
			await run(sim, "casino.bounty.place", A, {
				amountCents: 1500,
				targetSteamId: C,
			})
		);
		expect(p1.targetOpenCents).toBe(1500);
		const p2 = ok<{ targetOpenCents: number }>(
			await run(sim, "casino.bounty.place", B, {
				amountCents: 500,
				targetSteamId: C,
			})
		);
		expect(p2.targetOpenCents).toBe(2000);
		expect(await credits(A)).toBe(98_500);

		const snap = await sim.snapshot(C, { sections: ["bounty"] });
		const sections = (snap.body?.sections ?? {}) as Record<string, unknown>;
		expect(sections.bounty).toEqual({
			count: 2,
			openCents: 2000,
		});

		const top = (await (
			await sim.request("GET", "/bounties/top")
		).json()) as BountiesTopPage;
		expect(top.items[0]).toMatchObject({
			name: "Name 02",
			rank: 1,
			steamId: C,
			totalCents: 2000,
		});

		const row = sim.emit("casino.bounty.claim", B, { victimSteamId: C }, IMM);
		await sim.flush({ concurrent: 3 });
		const claim = (await sim.flush()).results.get(sim.eventId(row.seq));
		// The concurrent flush already acked it; re-emit nothing, check state.
		expect(claim).toBeUndefined();
		expect(await credits(B)).toBe(99_500 + 2000);
		const open = await GameBountyModel.countDocuments({ status: "open" });
		expect(open).toBe(0);
		expect(
			await run(sim, "casino.bounty.claim", A, { victimSteamId: C })
		).toMatchObject({ code: "NO_BOUNTY", status: "rejected" });
		const budget = await GameServerBudgetModel.findOne({
			serverId: sim.serverId,
		}).lean();
		expect(budget?.p2pTransfersCents).toBe(4000);
	});

	test("rules: self, absent target, claim result", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		expect(
			await run(sim, "casino.bounty.place", A, {
				amountCents: 100,
				targetSteamId: A,
			})
		).toMatchObject({ code: "CANNOT_TARGET_SELF", status: "rejected" });
		expect(
			await run(sim, "casino.bounty.place", A, {
				amountCents: 100,
				targetSteamId: D,
			})
		).toMatchObject({ code: "NOT_PRESENT", status: "rejected" });
		expect(
			await run(sim, "casino.bounty.place", A, {
				amountCents: 9,
				targetSteamId: B,
			})
		).toMatchObject({ code: "INVALID_PAYLOAD", status: "rejected" });
		ok(
			await run(sim, "casino.bounty.place", A, {
				amountCents: 250,
				targetSteamId: B,
			})
		);
		const claim = ok<BountyClaimResult>(
			await run(sim, "casino.bounty.claim", A, { victimSteamId: B })
		);
		expect(claim).toMatchObject({ bounties: 1, claimedCents: 250 });
		expect(await credits(A)).toBe(100_000);
	});

	test("the bounty drain is stopped by the p2p budget and suspends the token", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B, C]);
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { "budgets.p2pTransfersCents": 3000 } }
		);
		ok(
			await run(sim, "casino.bounty.place", A, {
				amountCents: 2000,
				targetSteamId: B,
			})
		);
		expect(
			await run(sim, "casino.bounty.claim", C, { victimSteamId: B })
		).toMatchObject({ code: "BUDGET_EXCEEDED", status: "rejected" });
		const server = await GameServerModel.findById(sim.serverId).lean();
		expect(server?.suspendedAt).toBeTruthy();
		expect(await credits(C)).toBe(100_000);
	});

	test("community servers cannot emit casino events", async () => {
		const sim = await createSimServer(app, { trust: "community" });
		await join(sim, [A, B]);
		expect(
			await run(sim, "casino.bounty.place", A, {
				amountCents: 100,
				targetSteamId: B,
			})
		).toMatchObject({ code: "FORBIDDEN_TYPE", status: "rejected" });
		const res = await sim.request("GET", "/bounties/top");
		expect(res.status).toBe(403);
	});
});

/* --------------------------------- minigames -------------------------------- */

describe("minigames.target.win", () => {
	test("pays $1–20 per winner once; roundKey and cooldown are enforced", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B, C]);
		const payload = {
			killerSteamId: A,
			roundKey: "te-000001",
			victimSteamId: C,
			winners: [A, B],
		};
		const win = ok<TargetWinResult>(
			await run(sim, "minigames.target.win", null, payload, { duplicate: true })
		);
		expect(win.payouts).toHaveLength(2);
		for (const p of win.payouts) {
			expect(p.cents).toBeGreaterThanOrEqual(100);
			expect(p.cents).toBeLessThanOrEqual(2000);
			// biome-ignore lint/performance/noAwaitInLoops: two players
			expect(await credits(p.steamId)).toBe(100_000 + p.cents);
		}
		expect(await GameTargetRoundModel.countDocuments()).toBe(1);
		expect(await run(sim, "minigames.target.win", null, payload)).toMatchObject(
			{ code: "ROUND_SETTLED", status: "rejected" }
		);
		expect(
			await run(sim, "minigames.target.win", null, {
				...payload,
				roundKey: "te-000002",
			})
		).toMatchObject({ code: "RATE_LIMITED", status: "rejected" });
		expect(
			await run(sim, "minigames.target.win", null, {
				...payload,
				roundKey: "te-000003",
				winners: [A, C],
			})
		).toMatchObject({ code: "INVALID_PAYLOAD", status: "rejected" });
		expect(
			await run(sim, "minigames.target.win", null, {
				...payload,
				roundKey: "te-000004",
				winners: [A, D],
			})
		).toMatchObject({ code: "NOT_PRESENT", status: "rejected" });
	});
});

/* ------------------------------ map end / leave ----------------------------- */

describe("casino escrow lifecycle", () => {
	test("casino.mapEnd refunds jackpot deposits, tower stakes and duels once", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B, C]);
		ok(
			await run(sim, "casino.jackpot.deposit", A, {
				amountCents: 1000,
				roundId: "round-me",
			})
		);
		ok(
			await run(sim, "casino.jackpot.deposit", B, {
				amountCents: 2000,
				roundId: "round-me",
			})
		);
		ok(
			await run(sim, "casino.towers.start", C, {
				difficulty: "easy",
				stakeCents: 300,
			})
		);
		ok(
			await run(sim, "casino.duel.create", A, {
				choice: "tails",
				game: "coinflip",
				opponentSteamId: B,
				stakeCents: 700,
			})
		);
		expect(await credits(A)).toBe(98_300);
		const res = ok<MapEndResult>(
			await run(
				sim,
				"casino.mapEnd",
				null,
				{ map: "pl_upward" },
				{ duplicate: true }
			)
		);
		expect(res).toEqual({
			duelsCancelled: 1,
			jackpotRefunds: 2,
			refundedCents: 1000 + 2000 + 300 + 700,
			towerRefunds: 1,
		});
		expect(await credits(A)).toBe(100_000);
		expect(await credits(B)).toBe(100_000);
		expect(await credits(C)).toBe(100_000);
		expect(await luckycoins(C)).toBe(85);
		const again = ok<MapEndResult>(
			await run(sim, "casino.mapEnd", null, { map: "pl_upward" })
		);
		expect(again.refundedCents).toBe(0);
	});

	test("session.end refunds the leaver's tower stake and cancels their duels", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		ok(
			await run(sim, "casino.towers.start", A, {
				difficulty: "medium",
				stakeCents: 900,
			})
		);
		ok(
			await run(sim, "casino.duel.create", B, {
				choice: "rock",
				game: "rps",
				opponentSteamId: A,
				stakeCents: 1200,
			})
		);
		sim.disconnect(A);
		await sim.flush({ duplicate: true });
		expect(await credits(A)).toBe(100_000);
		expect(await credits(B)).toBe(100_000);
		expect(await GameTowerRunModel.countDocuments({ status: "refunded" })).toBe(
			1
		);
		expect(await GameDuelModel.countDocuments({ status: "cancelled" })).toBe(1);
	});

	test("game-casino-expire refunds escrow idle for 2 h, once", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		ok(
			await run(sim, "casino.jackpot.deposit", A, {
				amountCents: 1100,
				roundId: "round-ex",
			})
		);
		ok(
			await run(sim, "casino.towers.start", B, {
				difficulty: "easy",
				stakeCents: 400,
			})
		);
		const old = new Date(Date.now() - 3 * 3600 * 1000);
		await GameJackpotRoundModel.updateMany({}, { $set: { lastEventAt: old } });
		await GameTowerRunModel.updateMany({}, { $set: { lastEventAt: old } });
		const [first, second] = await Promise.all([
			expireCasinoEscrow(),
			expireCasinoEscrow(),
		]);
		expect((first?.jackpotRounds ?? 0) + (second?.jackpotRounds ?? 0)).toBe(1);
		expect((first?.towerRuns ?? 0) + (second?.towerRuns ?? 0)).toBe(1);
		expect(await credits(A)).toBe(100_000);
		expect(await credits(B)).toBe(100_000);
		expect(await expireCasinoEscrow()).toEqual({
			duels: 0,
			jackpotRounds: 0,
			towerRuns: 0,
		});
	});
});
