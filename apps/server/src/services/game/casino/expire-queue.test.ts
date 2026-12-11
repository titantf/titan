// game-casino-expire on the delayed job queue: each open escrow is armed for
// its last event + 2 h, and the queued run, the backstop cron tick and a
// lock-less run firing together refund the stake exactly once.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	DelayedJobModel,
	GameJackpotRoundModel,
	GameTowerRunModel,
} from "@hype/db";
import { CASINO_ESCROW_TIMEOUT_SECONDS } from "@hype/game-contract";

import type { App } from "../../../app";
import { DUE_MARGIN_MS } from "../../../jobs/stream/arming";
import {
	armRecords,
	armRuleFor,
	fireTogether,
	queueRows,
} from "../../../jobs/test-helpers";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { credits, join, ok, run } from "./casino-test-helpers";
import { casinoExpire } from "./jobs";

const A = "76561198000004321";
const B = "76561198000000001";
const TTL_MS = CASINO_ESCROW_TIMEOUT_SECONDS * 1000;

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests(["GameDuel", "GameJackpotRound", "GameTowerRun"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await DelayedJobModel.deleteMany({});
});

describe("game-casino-expire via the delayed job queue", () => {
	test("armed at last event + 2 h; queue + backstop + lock-less run refund once", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		ok(
			await run(sim, "casino.jackpot.deposit", A, {
				amountCents: 1100,
				roundId: "round-q",
			})
		);
		ok(
			await run(sim, "casino.towers.start", B, {
				difficulty: "easy",
				stakeCents: 400,
			})
		);
		expect(await credits(A)).toBe(100_000 - 1100);
		expect(await credits(B)).toBe(100_000 - 400);

		const round = await GameJackpotRoundModel.findOne({}).lean();
		const tower = await GameTowerRunModel.findOne({}).lean();
		const roundRule = armRuleFor(
			casinoExpire,
			GameJackpotRoundModel.collection.collectionName
		);
		const towerRule = armRuleFor(
			casinoExpire,
			GameTowerRunModel.collection.collectionName
		);
		await armRecords(roundRule, [round?._id]);
		await armRecords(towerRule, [tower?._id]);
		const rows = await queueRows(casinoExpire.name);
		expect(rows.map((r) => r.runAt.getTime()).sort()).toEqual(
			[round?.lastEventAt, tower?.lastEventAt]
				.map((d) => (d as Date).getTime() + TTL_MS + DUE_MARGIN_MS)
				.sort()
		);

		// Both went quiet 3 h ago: due now.
		const old = new Date(Date.now() - 3 * 3_600_000);
		await GameJackpotRoundModel.updateMany({}, { $set: { lastEventAt: old } });
		await GameTowerRunModel.updateMany({}, { $set: { lastEventAt: old } });
		await armRecords(roundRule, [round?._id]);
		await armRecords(towerRule, [tower?._id]);
		await fireTogether(casinoExpire);

		expect(await credits(A)).toBe(100_000);
		expect(await credits(B)).toBe(100_000);
		expect(
			(await GameJackpotRoundModel.findById(round?._id).lean())?.status
		).not.toBe("open");
		expect((await GameTowerRunModel.findById(tower?._id).lean())?.status).toBe(
			"refunded"
		);
		expect(await queueRows(casinoExpire.name)).toHaveLength(0);
	});
});
