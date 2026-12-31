// Held value-flow events (#1134): a background event over its server's budget
// is held (`BUDGET_HELD`) and applied by the replay job once the budget has
// room, at most once; an immediate event is refused on the spot; a hold that
// never finds room is given up after `BUDGET_HOLD_HOURS`.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	GameAlertModel,
	GameEventModel,
	GameServerBudgetModel,
	GameServerModel,
	mongoose,
	NotificationModel,
	UserModel,
} from "@hype/db";
import { DEFAULT_BUDGETS } from "@hype/game-contract";

import type { App } from "../../../app";
import { registerTestEvents } from "../testing/fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { replayHeldEvents } from "./budget-replay";
import { BUDGET_HOLD_HOURS } from "./budget-text";
import { hourOf } from "./budgets";
import { A, B, credits } from "./protocol.fixtures";

let app: App;

beforeAll(async () => {
	app = await setupGameTests();
	registerTestEvents();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const HOUR = 3_600_000;

/** A server whose hourly credits-out cap is `limit` cents, with a player connected. */
async function capped(limit: number, steamId = A): Promise<SimServer> {
	const sim = await createSimServer(app);
	await GameServerModel.updateOne(
		{ _id: sim.serverId },
		{ $set: { "budgets.creditsOutCents": limit } }
	);
	sim.connect(steamId);
	await sim.flush();
	return sim;
}

const rowOf = (sim: SimServer, seq: number) =>
	GameEventModel.findOne({ installId: sim.installId, seq }).lean<{
		code?: string | null;
		extra?: Record<string, unknown> | null;
		status: string;
	}>();

/** Credits this server already gave out in the current hour. */
const givenOut = (sim: SimServer, cents: number) =>
	GameServerBudgetModel.updateOne(
		{ hour: hourOf(new Date()), serverId: sim.serverId },
		{ $set: { creditsOutCents: cents } },
		{ upsert: true }
	);

describe("the credit limit of a busy x1000 hour (#1945)", () => {
	/** HK MvM x1000, 24 Dec 2026, the hour of 16:00 UTC. */
	const BUSY_HOUR = 1_999_904;

	test("only official servers may give out $60,000 an hour", () => {
		expect(DEFAULT_BUDGETS.official.creditsOutCents).toBe(6_000_000);
		expect(DEFAULT_BUDGETS.community.creditsOutCents).toBe(200_000);
		expect(DEFAULT_BUDGETS.dev.creditsOutCents).toBe(200_000);
	});

	test("a big reward on top of that hour is paid at once; over the new limit it still waits and is paid once", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		await givenOut(sim, BUSY_HOUR);
		const fits = sim.emit("debug.testGrant", A, { cents: 1_000_000 });
		const first = await sim.flush();
		expect(first.results.get(sim.eventId(fits.seq))?.status).toBe("applied");
		expect(await credits(A)).toBe(1_000_000);

		await givenOut(sim, DEFAULT_BUDGETS.official.creditsOutCents - 1);
		const over = sim.emit("debug.testGrant", A, { cents: 600 });
		const second = await sim.flush();
		expect(second.results.get(sim.eventId(over.seq))?.code).toBe("BUDGET_HELD");
		const later = new Date(Date.now() + HOUR);
		expect(await replayHeldEvents(later)).toEqual({ applied: 1 });
		expect(await replayHeldEvents(later)).toEqual({});
		expect(await credits(A)).toBe(1_000_600);
	});

	test("staff get one message when an hour goes over $40,000, none at $39,999, and nothing is stopped", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		await UserModel.updateOne({ steamId: A }, { $set: { role: "admin" } });
		const admin = await UserModel.findOne({ steamId: A }).lean();
		const pages = () =>
			NotificationModel.find({
				recipientId: admin?._id,
				type: "game.server.budgetWarning",
			}).lean<{ title: string }[]>();
		const give = async (cents: number) => {
			const { seq } = sim.emit("debug.testGrant", A, { cents });
			const { results } = await sim.flush();
			expect(results.get(sim.eventId(seq))?.status).toBe("applied");
		};

		await givenOut(sim, 3_000_000);
		await give(999_900);
		expect(await pages()).toHaveLength(0);
		await give(200);
		expect((await pages()).map((p) => p.title)).toEqual([
			expect.stringContaining("Unusual amount of credits given out on "),
		]);
		await give(200);
		expect(await pages()).toHaveLength(1);
		expect(
			await GameAlertModel.countDocuments({
				"data.field": "creditsOutCents",
				kind: "budgetWarning",
				serverId: sim.serverId,
			})
		).toBe(1);
	});

	test("many small rewards at the same moment that together go over the level give exactly one message", async () => {
		const EACH = 10_000;
		const HOUR_LEVEL = 4_000_000;
		const DAY_LEVEL = 32_000_000;
		const players = Array.from({ length: 8 }, (_, i) =>
			String(76_561_198_300_000_000n + BigInt(i))
		);
		const sim = await createSimServer(app);
		for (const steamId of [A, ...players]) {
			sim.connect(steamId);
		}
		await sim.heartbeat();
		await sim.drain();
		await UserModel.updateOne({ steamId: A }, { $set: { role: "admin" } });
		const type = "game.server.budgetWarning";

		/** Messages sent when 8 players are paid in one batch after `spent`. */
		const messages = async (spent: number, hoursAgo: number) => {
			await GameServerBudgetModel.deleteMany({ serverId: sim.serverId });
			await GameAlertModel.deleteMany({ serverId: sim.serverId });
			await NotificationModel.deleteMany({ type });
			await GameServerBudgetModel.create({
				creditsOutCents: spent,
				hour: new Date(hourOf(new Date()).getTime() - hoursAgo * HOUR),
				serverId: sim.serverId,
			});
			const rows = players.map((id) =>
				sim.emit("debug.testGrant", id, { cents: EACH })
			);
			const { results } = await sim.flush();
			for (const { seq } of rows) {
				expect(results.get(sim.eventId(seq))?.status).toBe("applied");
			}
			return await NotificationModel.countDocuments({ type });
		};

		// The 1st, 2nd … 8th reward to land is the one that reaches the level.
		const hour: number[] = [];
		const day: number[] = [];
		for (let nth = 1; nth <= players.length; nth += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one batch at a time
			hour.push(await messages(HOUR_LEVEL - nth * EACH, 0));
			day.push(await messages(DAY_LEVEL - nth * EACH, 2));
		}
		expect(hour).toEqual(players.map(() => 1));
		expect(day).toEqual(players.map(() => 1));
		// One cent short of the level after all eight: no message.
		expect(await messages(HOUR_LEVEL - players.length * EACH - 1, 0)).toBe(0);
	}, 60_000);

	test("a reward held under the old limit is paid once under the new one, in the same hour", async () => {
		const sim = await capped(2_000_000);
		await givenOut(sim, BUSY_HOUR);
		const held = sim.emit("debug.testGrant", A, { cents: 1_000_000 });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(held.seq))?.code).toBe("BUDGET_HELD");
		expect(await credits(A)).toBe(0);

		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $unset: { "budgets.creditsOutCents": 1 } }
		);
		expect(await replayHeldEvents(new Date())).toEqual({ applied: 1 });
		expect(await replayHeldEvents(new Date())).toEqual({});
		expect(await credits(A)).toBe(1_000_000);
	});
});

describe("held budget events (#1134)", () => {
	test("a held grant waits while the hour is full, then is applied once by the replay", async () => {
		const sim = await capped(1000);
		sim.emit("debug.testGrant", A, { cents: 600 });
		const over = sim.emit("debug.testGrant", A, { cents: 600 });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(over.seq))).toMatchObject({
			code: "BUDGET_HELD",
			status: "rejected",
		});
		expect(await credits(A)).toBe(600);

		// Same hour: still no room, nothing moves.
		expect(await replayHeldEvents(new Date())).toEqual({ full: 1 });
		expect(await credits(A)).toBe(600);

		// Next hour: applied, and the row says it was held.
		const later = new Date(Date.now() + HOUR);
		expect(await replayHeldEvents(later)).toEqual({ applied: 1 });
		expect(await credits(A)).toBe(1200);
		const row = await rowOf(sim, over.seq);
		expect(row?.status).toBe("applied");
		expect(row?.code ?? null).toBeNull();
		expect(row?.extra?.heldFor).toMatchObject({ field: "creditsOutCents" });

		// Never twice.
		expect(await replayHeldEvents(later)).toEqual({});
		expect(await credits(A)).toBe(1200);
	});

	test("an event larger than the whole cap stays held until staff raise the cap", async () => {
		const sim = await capped(1000);
		const big = sim.emit("debug.testGrant", A, { cents: 1500 });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(big.seq))?.code).toBe("BUDGET_HELD");
		const later = new Date(Date.now() + HOUR);
		expect(await replayHeldEvents(later)).toEqual({ oversize: 1 });
		expect(await credits(A)).toBe(0);
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { "budgets.creditsOutCents": 5000 } }
		);
		expect(await replayHeldEvents(later)).toEqual({ applied: 1 });
		expect(await credits(A)).toBe(1500);
	});

	test("a full server with a long queue does not hold up the others (#5002)", async () => {
		const busy = await capped(1000);
		busy.emit("debug.testGrant", A, { cents: 600 });
		const over = busy.emit("debug.testGrant", A, { cents: 600 });
		await busy.flush();
		const held = await GameEventModel.findOne({
			installId: busy.installId,
			seq: over.seq,
		}).lean();
		// 500 more that wait on the same server, all older than the other one's.
		await GameEventModel.collection.insertMany(
			Array.from({ length: 500 }, (_, i) => ({
				...held,
				_id: new mongoose.Types.ObjectId(),
				eventId: busy.eventId(10_000 + i),
				occurredAt: new Date(Date.now() - HOUR),
				seq: 10_000 + i,
			}))
		);

		const other = await capped(1000, B);
		other.emit("debug.testGrant", B, { cents: 600 });
		other.emit("debug.testGrant", B, { cents: 600 });
		await other.flush();
		expect(await credits(B)).toBe(600);
		await GameServerModel.updateOne(
			{ _id: other.serverId },
			{ $set: { "budgets.creditsOutCents": 5000 } }
		);

		expect(await replayHeldEvents(new Date())).toEqual({ applied: 1, full: 1 });
		expect(await credits(B)).toBe(1200);
		expect(await credits(A)).toBe(600);
	});

	test("a budget that never has room does not hold up a reward from another one (#5741)", async () => {
		const sim = await capped(1000);
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { "budgets.itemsDestroyed": 0 } }
		);
		const never = sim.emit("debug.testDestroy", A, { items: 1 });
		sim.emit("debug.testGrant", A, { cents: 600 });
		const over = sim.emit("debug.testGrant", A, { cents: 600 });
		const { results } = await sim.flush();
		for (const { seq } of [never, over]) {
			expect(results.get(sim.eventId(seq))?.code).toBe("BUDGET_HELD");
		}
		// More older ones of the full budget than one read takes.
		const held = await GameEventModel.findOne({
			installId: sim.installId,
			seq: never.seq,
		}).lean();
		await GameEventModel.collection.insertMany(
			Array.from({ length: 500 }, (_, i) => ({
				...held,
				_id: new mongoose.Types.ObjectId(),
				eventId: sim.eventId(10_000 + i),
				occurredAt: new Date(Date.now() - HOUR),
				seq: 10_000 + i,
			}))
		);

		expect(await replayHeldEvents(new Date())).toEqual({ full: 2 });
		expect(await credits(A)).toBe(600);
		const later = new Date(Date.now() + HOUR);
		expect(await replayHeldEvents(later)).toEqual({ applied: 1, full: 1 });
		expect(await credits(A)).toBe(1200);
		expect((await rowOf(sim, never.seq))?.code).toBe("BUDGET_HELD");
	});

	test("an event a player waits on is refused, not held", async () => {
		const sim = await capped(1000);
		sim.emit("debug.testImmediate", A, { cents: 600 });
		const over = sim.emit("debug.testImmediate", A, { cents: 600 });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(over.seq))).toMatchObject({
			code: "BUDGET_EXCEEDED",
			status: "rejected",
		});
		expect(await replayHeldEvents(new Date(Date.now() + HOUR))).toEqual({});
		expect(await credits(A)).toBe(600);
	});

	test(`a hold with no room for ${BUDGET_HOLD_HOURS} hours is given up and nothing moves`, async () => {
		const sim = await capped(1000);
		sim.emit("debug.testGrant", A, { cents: 600 });
		const over = sim.emit("debug.testGrant", A, { cents: 600 });
		await sim.flush();
		const late = new Date(Date.now() + (BUDGET_HOLD_HOURS + 1) * HOUR);
		expect(await replayHeldEvents(late)).toEqual({ gaveUp: 1 });
		const row = await rowOf(sim, over.seq);
		expect(row).toMatchObject({ code: "BUDGET_EXCEEDED", status: "rejected" });
		expect(await credits(A)).toBe(600);
		// Only counters wait for a result in the game: nothing to tell it here.
		expect(((await sim.revs([A])) as { notices?: unknown }).notices).toBe(
			undefined
		);
	});
});
