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
	GameDuelModel,
	GameJackpotRoundModel,
	GameTargetRoundModel,
	GameTowerRunModel,
	LedgerEntryModel,
} from "@hype/db";
import type { MapEndResult, TargetWinResult } from "@hype/game-contract";

import type { App } from "../../../app";
import { failOnCall } from "../../market/testing/failpoint";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { credits, join, luckycoins, ok, run } from "./casino-test-helpers";
import { expireCasinoEscrow } from "./lifecycle";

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
		expect(res).toMatchObject({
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

	test("casino.mapEnd of a plugin start gives back towers and duels, not the jackpot", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B, C]);
		ok(
			await run(sim, "casino.jackpot.deposit", A, {
				amountCents: 1000,
				roundId: "round-reload",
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
		const res = ok<MapEndResult>(
			await run(
				sim,
				"casino.mapEnd",
				null,
				{ keepJackpot: true, map: "pl_upward" },
				{ duplicate: true }
			)
		);
		expect(res).toMatchObject({
			duelsCancelled: 1,
			jackpotRefunds: 0,
			refundedCents: 300 + 700,
			towerRefunds: 1,
		});
		expect(await credits(A)).toBe(99_000);
		expect(await credits(C)).toBe(100_000);
		expect(await GameJackpotRoundModel.countDocuments({ status: "open" })).toBe(
			1
		);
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

	test("a stake that cannot be refunded does not keep back the others (#4032)", async () => {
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
		const old = { $set: { lastEventAt: new Date(Date.now() - 3 * 3_600_000) } };
		await GameJackpotRoundModel.updateMany({}, old);
		await GameTowerRunModel.updateMany({}, old);
		const armed = failOnCall(LedgerEntryModel, "insertMany");
		try {
			await expect(expireCasinoEscrow()).rejects.toThrow(
				"1 stakes left in game could not be refunded"
			);
		} finally {
			armed.restore();
		}
		expect(await credits(A)).toBe(98_900);
		expect(await credits(B)).toBe(100_000);
		expect(await expireCasinoEscrow()).toEqual({
			duels: 0,
			jackpotRounds: 1,
			towerRuns: 0,
		});
		expect(await credits(A)).toBe(100_000);
	});
});
