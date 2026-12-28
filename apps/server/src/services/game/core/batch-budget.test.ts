// events:batch performance guards: a batch stops starting new events once
// its time budget is spent (the rest answer `retry BATCH_TIME_BUDGET` and
// drain exactly once on the next requests, well inside the plugin's 10 s
// timeout), and a re-sent batch is answered from one preload read instead of
// a lookup per event.
import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	GameEventModel,
	GameInstallModel,
	GameRateWindowModel,
	ProfileModel,
} from "@hype/db";
import { LIMITS } from "@hype/game-contract";

import type { App } from "../../../app";
import { namespaceOf, profileOps } from "../../../testing/profiler";
import { faults, registerTestEvents } from "../testing/fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { BATCH_TIME_BUDGET_MS, batchTuning, processBatch } from "./batch";

let app: App;

beforeAll(async () => {
	app = await setupGameTests();
	registerTestEvents();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	batchTuning.timeBudgetMs = BATCH_TIME_BUDGET_MS;
});

afterEach(() => {
	batchTuning.timeBudgetMs = BATCH_TIME_BUDGET_MS;
});

const PLAYERS = Array.from({ length: 8 }, (_, i) =>
	String(76_561_198_300_000_000n + BigInt(i))
);
const GRANTS = 12;

function queue(sim: Awaited<ReturnType<typeof createSimServer>>) {
	for (const steamId of PLAYERS) {
		sim.connect(steamId);
		for (let i = 0; i < GRANTS; i += 1) {
			sim.emit("debug.testGrant", steamId, { cents: 1 });
		}
	}
	return PLAYERS.length * (GRANTS + 1);
}

describe("events:batch time budget", () => {
	test("stops at the budget; the rest drains exactly once", async () => {
		const sim = await createSimServer(app);
		const total = queue(sim);
		// Corroborates every session.start (presence, §5.4).
		await sim.heartbeat();
		batchTuning.timeBudgetMs = 1;
		const first = await sim.flush();
		const body = first.responses[0]?.body;
		expect(first.responses[0]?.status).toBe(200);
		const deferred = (body?.results ?? []).filter(
			(r) => r.status === "retry" && r.code === "BATCH_TIME_BUDGET"
		);
		expect(deferred.length).toBeGreaterThan(0);
		const storedAfterFirst = await GameEventModel.countDocuments({});
		expect(storedAfterFirst).toBeLessThan(total);
		// Nothing past a deferred event of the same chain was applied.
		batchTuning.timeBudgetMs = BATCH_TIME_BUDGET_MS;
		await sim.drain(10);
		expect(await GameEventModel.countDocuments({ status: "applied" })).toBe(
			total
		);
		for (const steamId of PLAYERS) {
			// biome-ignore lint/performance/noAwaitInLoops: one profile at a time
			const profile = await ProfileModel.findOne({ steamId }).lean();
			expect(profile?.credits).toBe(GRANTS);
		}
	}, 60_000);
});

describe("events:batch round trips", () => {
	test("a re-sent batch is answered from one preload read", async () => {
		const sim = await createSimServer(app);
		const total = queue(sim);
		// This test counts reads: a slow machine must not cut the batch short.
		batchTuning.timeBudgetMs = 30_000;
		// Applied, but the response is lost: the plugin sends it again.
		await sim.heartbeat();
		await sim.flush({ dropResponse: true });
		expect(await GameEventModel.countDocuments({})).toBe(total);

		const { ops, result: again } = await profileOps(() => sim.flush(), {
			ns: namespaceOf("game_events"),
			op: "query",
		});
		const statuses = new Set(
			(again.responses[0]?.body?.results ?? []).map((r) => r.status)
		);
		expect([...statuses]).toEqual(["duplicate"]);
		const eventReads = ops.length;
		// Previously one findOne per event (total); now the batch preload.
		expect(eventReads).toBeLessThanOrEqual(2);
	}, 60_000);
});

describe("events:batch reads next to the meter (#1459)", () => {
	test("a batch over the server's minute stores and applies nothing", async () => {
		const sim = await createSimServer(app);
		// The minute the batch lands in, and the next one on a slow machine.
		const minute = Math.floor(Date.now() / 60_000) * 60_000;
		await GameRateWindowModel.create(
			[minute, minute + 60_000].map((start) => ({
				count: LIMITS.eventsPerServerPerMinute,
				expiresAt: new Date(start + 3_600_000),
				key: `ev:${sim.serverId}`,
				window: new Date(start),
			}))
		);
		const steamId = PLAYERS[0] as string;
		sim.connect(steamId);
		sim.emit("debug.testGrant", steamId, { cents: 1 });
		sim.emit("debug.testGrant", steamId, { cents: 1 });
		const body = sim.batchBody(sim.outbox);
		// A malformed event is stored as rejected, but only after the meter.
		const events = body.events.map((e, i) => (i === 1 ? { ...e, v: 0 } : e));
		const refused = await sim.postBatch({ ...body, events });
		expect(refused.status).toBe(429);
		expect(await GameEventModel.countDocuments({})).toBe(0);
		// The lease is free again: the same batch goes through a minute later.
		await GameRateWindowModel.deleteMany({ key: `ev:${sim.serverId}` });
		const sent = await sim.postBatch({ ...body, events });
		expect(sent.body?.results.map((r) => r.code ?? r.status)).toEqual([
			"applied",
			"INVALID_ENVELOPE",
			"applied",
		]);
		const profile = await ProfileModel.findOne({ steamId }).lean();
		expect(profile?.credits).toBe(1);
	}, 30_000);

	test("each batch of a known boot is recorded and answers the seq floor", async () => {
		const sim = await createSimServer(app);
		const steamId = PLAYERS[0] as string;
		sim.emit("debug.testGrant", steamId, { cents: 1 });
		await sim.flush();
		const { installId } = sim;
		const old = new Date(Date.now() - 600_000);
		await GameInstallModel.updateOne(
			{ installId },
			{ $set: { lastBatchAt: old } }
		);
		sim.map = "koth_viaduct";
		const row = sim.emit("debug.testGrant", steamId, { cents: 1 });
		const next = await sim.flush();
		expect(next.responses[0]?.body?.seqFloor).toBe(row.seq);
		const install = await GameInstallModel.findOne({ installId }).lean();
		expect(install).toMatchObject({ map: "koth_viaduct", maxSeq: row.seq });
		expect(install?.lastBatchAt?.getTime()).toBeGreaterThan(old.getTime());
	}, 30_000);
});

describe("events:batch bounded requests (soak-batch-request-unbounded)", () => {
	test("an event losing WriteConflicts stops retrying at the budget", async () => {
		const sim = await createSimServer(app);
		const steamId = PLAYERS[0] as string;
		sim.connect(steamId);
		await sim.heartbeat();
		await sim.drain();
		await ProfileModel.updateOne({ steamId }, { $set: { credits: 0 } });
		const row = sim.emit("debug.testFault", steamId, { mode: "conflict" });
		// Time for a second try on a slow machine too: the first one alone can take
		// 300 ms there.
		batchTuning.timeBudgetMs = 2000;
		faults.conflicts = 0;
		const started = performance.now();
		const out = await sim.flush();
		const elapsed = performance.now() - started;
		const result = out.results.get(sim.eventId(row.seq));
		expect(result?.status).toBe("retry");
		expect(result?.code).toBe("BATCH_TIME_BUDGET");
		// Previously the driver retried for up to 120 s.
		expect(elapsed).toBeLessThan(20_000);
		expect(faults.conflicts).toBeGreaterThan(1);
		expect(
			await GameEventModel.countDocuments({ seq: row.seq, status: "applied" })
		).toBe(0);
	}, 30_000);

	test("an overlapping copy of a batch applies nothing (one batch per install)", async () => {
		const sim = await createSimServer(app);
		const total = queue(sim);
		await sim.heartbeat();
		const out = await sim.flush({ concurrent: 3, singleFlight: true });
		const codes = out.responses.map((r) =>
			[
				...new Set((r.body?.results ?? []).map((e) => e.code ?? e.status)),
			].join()
		);
		expect(codes.filter((c) => c === "BATCH_IN_PROGRESS")).toHaveLength(2);
		for (const r of out.responses) {
			expect(r.status).toBe(200);
		}
		// The lease is released: the remaining rows drain exactly once.
		await sim.drain(10);
		expect(await GameEventModel.countDocuments({ status: "applied" })).toBe(
			total
		);
		for (const steamId of PLAYERS) {
			// biome-ignore lint/performance/noAwaitInLoops: one profile at a time
			const profile = await ProfileModel.findOne({ steamId }).lean();
			expect(profile?.credits).toBe(GRANTS);
		}
	}, 60_000);

	test("a player's own action does not wait for the batch in flight (#3468)", async () => {
		const sim = await createSimServer(app);
		const [a, b] = PLAYERS as [string, string];
		sim.connect(a);
		sim.connect(b);
		await sim.heartbeat();
		await sim.drain();
		const { installId } = sim;
		// The main batch is still being applied by another request.
		await GameInstallModel.updateOne(
			{ installId },
			{
				$set: {
					batchLeaseId: "other",
					batchLeaseUntil: new Date(Date.now() + 60_000),
				},
			}
		);
		const press = sim.emit("debug.testGrant", a, { cents: 1 });
		const counters = sim.emit("debug.testGrant", b, { cents: 1 });
		const pressed = await sim.postBatch({
			...sim.batchBody([press]),
			lane: "press",
		});
		expect(pressed.body?.results.map((r) => r.status)).toEqual(["applied"]);
		expect(pressed.body?.config?.pressLane).toBe(true);
		const waits = await sim.postBatch(sim.batchBody([counters]));
		expect(waits.body?.results.map((r) => r.code)).toEqual([
			"BATCH_IN_PROGRESS",
		]);
		// Its lease is free again, the other request keeps its own.
		const install = await GameInstallModel.findOne({ installId }).lean();
		expect(install).toMatchObject({
			batchLeaseId: "other",
			pressLeaseId: null,
			pressLeaseUntil: null,
		});
	}, 30_000);

	test("an overlapping copy of a press batch applies nothing", async () => {
		const sim = await createSimServer(app);
		const a = PLAYERS[0] as string;
		sim.connect(a);
		await sim.heartbeat();
		await sim.drain();
		await GameInstallModel.updateOne(
			{ installId: sim.installId },
			{ $set: { pressLeaseUntil: new Date(Date.now() + 60_000) } }
		);
		const row = sim.emit("debug.testGrant", a, { cents: 1 });
		const copy = await sim.postBatch({
			...sim.batchBody([row]),
			lane: "press",
		});
		expect(copy.body?.results.map((r) => r.code)).toEqual([
			"BATCH_IN_PROGRESS",
		]);
		// The same row in both lanes at once (a second try that came back in the
		// other one) still counts once.
		await GameInstallModel.updateOne(
			{ installId: sim.installId },
			{ $set: { pressLeaseUntil: null } }
		);
		const both = await Promise.all([
			sim.postBatch({ ...sim.batchBody([row]), lane: "press" }),
			sim.postBatch(sim.batchBody([row])),
		]);
		expect(both.map((r) => r.status)).toEqual([200, 200]);
		await sim.drain();
		expect(
			await GameEventModel.countDocuments({ seq: row.seq, status: "applied" })
		).toBe(1);
		const profile = await ProfileModel.findOne({ steamId: a }).lean();
		expect(profile?.credits).toBe(1);
	}, 30_000);

	test("no event starts once the request was aborted", async () => {
		const sim = await createSimServer(app);
		queue(sim);
		await sim.heartbeat();
		const controller = new AbortController();
		controller.abort();
		const server = await import("@hype/db").then((db) =>
			db.GameServerModel.findOne({}).sort({ _id: -1 }).lean()
		);
		if (!server) {
			throw new Error("no server");
		}
		const { toServerCtx } = await import("./trust");
		const res = await processBatch(
			toServerCtx(server),
			sim.batchBody(sim.outbox),
			{ signal: controller.signal }
		);
		expect(new Set(res.results.map((r) => r.status))).toEqual(
			new Set(["retry"])
		);
		expect(res.results.map((r) => r.code)).toContain("BATCH_TIME_BUDGET");
		expect(await GameEventModel.countDocuments({})).toBe(0);
	}, 30_000);
});
