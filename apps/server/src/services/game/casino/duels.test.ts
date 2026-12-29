// casino.duel: coinflip, rock paper scissors, and the rules.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { BlockModel, GameDuelModel, ProfileModel } from "@hype/db";
import { hashSeed, roll } from "@hype/db/lib/fair";
import type {
	DuelAcceptResult,
	DuelCreateResult,
	MapEndResult,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { budgetUsed, credits, IMM, join, ok, run } from "./casino-test-helpers";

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
		expect(await budgetUsed(sim, "p2pTransfersCents")).toBe(2500);
		expect(
			await run(sim, "casino.duel.accept", B, {
				challengerSteamId: A,
				choice: "tails",
				duelId: created.duelId,
			})
		).toMatchObject({ code: "DUEL_CLOSED", status: "rejected" });
	});

	test("no challenge between two players when one blocked the other (#4425)", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		const idOf = async (steamId: string) =>
			(await ProfileModel.findOne({ steamId }).lean())?.userId;
		await BlockModel.create({
			blockedId: await idOf(A),
			blockerId: await idOf(B),
		});
		const challenge = { choice: "heads", game: "coinflip", stakeCents: 2500 };
		expect(
			await run(sim, "casino.duel.create", A, {
				...challenge,
				opponentSteamId: B,
			})
		).toMatchObject({ code: "BLOCKED", status: "rejected" });
		expect(
			await run(sim, "casino.duel.create", B, {
				...challenge,
				opponentSteamId: A,
			})
		).toMatchObject({ code: "BLOCKED", status: "rejected" });
		expect(await GameDuelModel.countDocuments({})).toBe(0);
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

	test("a challenge from a deleted account is closed, the opponent can go on", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B, C]);
		const challenge = (from: string) =>
			run(sim, "casino.duel.create", from, {
				choice: "heads",
				game: "coinflip",
				opponentSteamId: B,
				stakeCents: 100,
			});
		const { duelId } = ok<DuelCreateResult>(await challenge(A));
		await ProfileModel.deleteOne({ steamId: A });
		const end = ok<MapEndResult>(
			await run(sim, "casino.mapEnd", null, { map: "pl_upward" })
		);
		expect(end.duelsCancelled).toBe(0);
		const duel = await GameDuelModel.findById(duelId).lean();
		expect(duel?.status).toBe("cancelled");
		ok<DuelCreateResult>(await challenge(C));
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
