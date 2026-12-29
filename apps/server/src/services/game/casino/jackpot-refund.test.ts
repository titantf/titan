// In-game jackpot refunds (titantf/titan#1254): `casino.jackpot.refund`
// (timeout, disconnect, restart), the map-end refund list, the notice on the
// next join for a player who was away, the job's lone-round backstop and the
// log line, all with Lucky Coins (#1770). Every refund pays once, whatever is replayed.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_casino?replicaSet=rs0 \
//      bun test src/services/game/casino/jackpot-refund.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { GameJackpotRoundModel, ProfileModel } from "@hype/db";
import {
	JACKPOT_LONE_BACKSTOP_SECONDS,
	JACKPOT_REFUNDED_NOTICE,
	type JackpotRefundResult,
	type MapEndResult,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { join, luckycoins, ok, run } from "./casino-test-helpers";
import { jackpotRefundLine } from "./escrow";
import { expireCasinoEscrow } from "./lifecycle";

const A = "76561198000004321";
const B = "76561198000000001";

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests(["GameJackpotRound"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

async function deposit(sim: SimServer, steamId: string, roundId: string) {
	ok(
		await run(sim, "casino.jackpot.deposit", steamId, {
			coins: 10,
			roundId,
		})
	);
}

/** The player joins again; the notices of every answer. */
async function rejoinNotices(sim: SimServer, steamId: string) {
	sim.connect(steamId);
	await sim.heartbeat();
	const flushes = await sim.drain();
	return flushes.flatMap((f) =>
		f.responses.flatMap((r) => r.body?.notices ?? [])
	);
}

const refund = (sim: SimServer, payload: Record<string, unknown>) =>
	run(sim, "casino.jackpot.refund", null, payload, { duplicate: true });

/** Sent once: a replayed rejection answers `duplicate`, not `rejected`. */
const refundOnce = (sim: SimServer, payload: Record<string, unknown>) =>
	run(sim, "casino.jackpot.refund", null, payload);

describe("casino.jackpot.refund", () => {
	test("timeout refunds the lone entry once; the round resets", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await deposit(sim, A, "round-to");
		expect(await luckycoins(A)).toBe(90);
		const res = ok<JackpotRefundResult>(
			await refund(sim, { reason: "timeout", roundId: "round-to" })
		);
		expect(res).toEqual({
			reason: "timeout",
			refundedCents: 0,
			refundedCoins: 10,
			refunds: [
				{
					amountCents: 0,
					coins: 10,
					notify: true,
					reason: "timeout",
					roundId: "round-to",
					steamId: A,
				},
			],
		});
		expect(await luckycoins(A)).toBe(100);
		// A retry (new event) after the refund pays nothing more.
		const again = ok<JackpotRefundResult>(
			await refund(sim, { reason: "timeout", roundId: "round-to" })
		);
		expect(again.refunds).toEqual([]);
		expect(await luckycoins(A)).toBe(100);
		const round = await GameJackpotRoundModel.findOne({
			roundId: "round-to",
		}).lean();
		expect(round?.status).toBe("refunded");
		expect(round?.refundReason).toBe("timeout");
		expect(round?.noticeSteamIds ?? []).toEqual([]);
		// The pot reset: a new round can start on this server.
		await deposit(sim, A, "round-to2");
	});

	test("a round with two entrants is not refundable (it is drawn)", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await deposit(sim, A, "round-two");
		await deposit(sim, B, "round-two");
		const res = await refundOnce(sim, {
			reason: "timeout",
			roundId: "round-two",
		});
		expect(res.status).toBe("rejected");
		expect(res.code).toBe("NOT_REFUNDABLE");
		const gone = await refund(sim, {
			reason: "disconnect",
			roundId: "round-two",
			steamId: A,
		});
		expect(gone.code).toBe("NOT_REFUNDABLE");
		expect(await luckycoins(A)).toBe(90);
		const unknown = await refund(sim, { reason: "timeout", roundId: "nope-1" });
		expect(unknown.code).toBe("ROUND_NOT_FOUND");
	});

	test("disconnect credits the leaver offline; the notice waits for their next join", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await deposit(sim, A, "round-dc");
		sim.disconnect(A);
		await sim.flush();
		const wrong = await refund(sim, {
			reason: "disconnect",
			roundId: "round-dc",
			steamId: B,
		});
		expect(wrong.code).toBe("NOT_REFUNDABLE");
		const res = ok<JackpotRefundResult>(
			await refund(sim, {
				reason: "disconnect",
				roundId: "round-dc",
				steamId: A,
			})
		);
		expect(res.refunds).toEqual([
			{
				amountCents: 0,
				coins: 10,
				notify: false,
				reason: "disconnect",
				roundId: "round-dc",
				steamId: A,
			},
		]);
		expect(await luckycoins(A)).toBe(100);
		const waiting = await GameJackpotRoundModel.findOne({
			roundId: "round-dc",
		}).lean();
		expect(waiting?.noticeSteamIds).toEqual([A]);

		expect(await rejoinNotices(sim, A)).toContainEqual(
			expect.objectContaining({
				data: {
					amountCents: 0,
					coins: 10,
					reason: "disconnect",
					roundId: "round-dc",
				},
				kind: JACKPOT_REFUNDED_NOTICE,
				steamId: A,
			})
		);
		const seen = await GameJackpotRoundModel.findOne({
			roundId: "round-dc",
		}).lean();
		expect(seen?.noticeSteamIds).toEqual([]);

		// Once: the next join has no notice and nothing more is paid.
		sim.disconnect(A);
		expect(
			(await rejoinNotices(sim, A)).filter(
				(n) => n.kind === JACKPOT_REFUNDED_NOTICE
			)
		).toEqual([]);
		expect(await luckycoins(A)).toBe(100);
	});

	test("restart refunds every open round of the server; map end lists its refunds", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await deposit(sim, A, "round-rs");
		const res = ok<JackpotRefundResult>(
			await refund(sim, { reason: "restart" })
		);
		expect(res.refundedCoins).toBe(10);
		expect(res.refunds[0]).toMatchObject({ notify: false, reason: "restart" });
		expect(await luckycoins(A)).toBe(100);

		await deposit(sim, A, "round-me");
		await deposit(sim, B, "round-me");
		const end = ok<MapEndResult>(
			await run(sim, "casino.mapEnd", null, { map: "pl_upward" })
		);
		expect(end.jackpot).toEqual([
			{
				amountCents: 0,
				coins: 10,
				notify: true,
				reason: "map_end",
				roundId: "round-me",
				steamId: A,
			},
			{
				amountCents: 0,
				coins: 10,
				notify: true,
				reason: "map_end",
				roundId: "round-me",
				steamId: B,
			},
		]);
		expect(await luckycoins(B)).toBe(100);
		const none = ok<JackpotRefundResult>(
			await refund(sim, { reason: "restart" })
		);
		expect(none.refunds).toEqual([]);
	});

	test("the expire job refunds a lone round the plugin never cancelled", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await deposit(sim, A, "round-lo");
		const old = new Date(
			Date.now() - (JACKPOT_LONE_BACKSTOP_SECONDS + 60) * 1000
		);
		await GameJackpotRoundModel.updateMany({}, { $set: { startedAt: old } });
		expect((await expireCasinoEscrow()).jackpotRounds).toBe(1);
		expect(await luckycoins(A)).toBe(100);
		const round = await GameJackpotRoundModel.findOne({
			roundId: "round-lo",
		}).lean();
		expect(round?.refundReason).toBe("timeout");
		expect((await expireCasinoEscrow()).jackpotRounds).toBe(0);
	});

	test("a deleted account in the round does not hold up the others", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await deposit(sim, A, "round-del");
		await deposit(sim, B, "round-del");
		// What the account deletion leaves: no profile, an empty Steam id.
		await ProfileModel.deleteOne({ steamId: A });
		await GameJackpotRoundModel.updateOne(
			{ roundId: "round-del" },
			{ $set: { "entries.0.steamId": "" } }
		);
		const end = ok<MapEndResult>(
			await run(sim, "casino.mapEnd", null, { map: "pl_upward" })
		);
		expect(end.jackpot?.map((r) => r.steamId)).toEqual([B]);
		expect(end.jackpotRefunds).toBe(1);
		expect(await luckycoins(B)).toBe(100);
		const round = await GameJackpotRoundModel.findOne({
			roundId: "round-del",
		}).lean();
		expect(round?.status).toBe("refunded");
		// The server can start the next round.
		await deposit(sim, B, "round-next");
		expect(await luckycoins(B)).toBe(90);
	});

	test("log line format", () => {
		expect(
			jackpotRefundLine({
				amountCents: 0,
				coins: 25,
				notify: true,
				reason: "timeout",
				roundId: "jp170000000012345",
				steamId: A,
			})
		).toBe(
			`[jackpot] refund round=jp170000000012345 steamid=${A} amount=0 coins=25 reason=timeout`
		);
	});
});
