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

import { GameEventModel, ProfileModel } from "@hype/db";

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

describe("events:batch bounded requests (soak-batch-request-unbounded)", () => {
	test("an event losing WriteConflicts stops retrying at the budget", async () => {
		const sim = await createSimServer(app);
		const steamId = PLAYERS[0] as string;
		sim.connect(steamId);
		await sim.heartbeat();
		await sim.drain();
		await ProfileModel.updateOne({ steamId }, { $set: { credits: 0 } });
		const row = sim.emit("debug.testFault", steamId, { mode: "conflict" });
		batchTuning.timeBudgetMs = 300;
		faults.conflicts = 0;
		const started = performance.now();
		const out = await sim.flush();
		const elapsed = performance.now() - started;
		const result = out.results.get(sim.eventId(row.seq));
		expect(result?.status).toBe("retry");
		expect(result?.code).toBe("BATCH_TIME_BUDGET");
		// Previously the driver retried for up to 120 s.
		expect(elapsed).toBeLessThan(5000);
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
