// Foundation tests (ARCHITECTURE.md §14.1 items 1–6, 8, 16): exactly-once
// under duplicated, replayed and concurrent batches; conflicts; out-of-order
// counters; fault injection; the error adapter; the per-player chain.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	GameEventAttemptModel,
	GameEventModel,
	GameInstallModel,
	GamePlayerStateModel,
	GameRateWindowModel,
	InventoryItemModel,
	LedgerEntryModel,
	NotificationModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import { ambientSession, withTransaction } from "@hype/db/lib/tx";
import { LIMITS } from "@hype/game-contract";

import type { App } from "../../../app";
import { faults, registerTestEvents } from "../testing/fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { runEventTransaction } from "./tx";

const A = "76561198000004321";
const B = "76561198000000001";

let app: App;

beforeAll(async () => {
	app = await setupGameTests();
	registerTestEvents();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	faults.failAfterWrites = true;
});

async function credits(steamId: string) {
	return (await ProfileModel.findOne({ steamId }).lean())?.credits ?? 0;
}

async function ledger(steamId: string) {
	const p = await ProfileModel.findOne({ steamId }).lean();
	return p ? LedgerEntryModel.countDocuments({ userId: p.userId }) : 0;
}

describe("ambient transaction", () => {
	test("ambientSession() exposes Mongoose's transaction ALS store (pinned to the installed Mongoose)", async () => {
		expect(ambientSession()).toBeNull();
		const { value } = await runEventTransaction(async (session) => {
			const ambient = ambientSession();
			// withTransaction runs inline in the ambient session.
			const nested = await withTransaction((s) => Promise.resolve(s));
			return { nested: nested === session, same: ambient === session };
		});
		expect(value).toEqual({ nested: true, same: true });
		expect(ambientSession()).toBeNull();
	});
});

describe("exactly-once", () => {
	test("same batch twice (sequential) applies once; the copy is a duplicate with the stored result", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		const row = sim.emit("debug.testGrant", A, { cents: 100 });
		const { responses } = await sim.flush({ duplicate: true });
		expect(responses).toHaveLength(2);
		const id = sim.eventId(row.seq);
		const first = responses[0]?.body?.results.find((r) => r.id === id);
		const second = responses[1]?.body?.results.find((r) => r.id === id);
		expect(first?.status).toBe("applied");
		expect(second?.status).toBe("duplicate");
		expect(second?.original).toBe("applied");
		expect(second?.result).toEqual(first?.result);
		expect(first?.result).toEqual({ balance: 100 });
		expect(await credits(A)).toBe(100);
		expect(await ledger(A)).toBe(1);
		expect(sim.outbox).toHaveLength(0);
	});

	test("the same batch 6× in parallel applies once", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const rows = [
			sim.emit("debug.testGrant", A, { cents: 10 }),
			sim.emit("debug.testGrant", A, { cents: 20 }),
			sim.emit("debug.testGrant", A, { cents: 30 }),
		];
		const { responses } = await sim.flush({ concurrent: 6 });
		expect(responses.every((r) => r.status === 200)).toBe(true);
		for (const row of rows) {
			const id = sim.eventId(row.seq);
			const statuses = responses.map(
				(r) => r.body?.results.find((x) => x.id === id)?.status
			);
			expect(statuses.filter((s) => s === "applied")).toHaveLength(1);
			expect(
				statuses.every(
					(s) => s === "applied" || s === "duplicate" || s === "retry"
				)
			).toBe(true);
		}
		await sim.drain();
		expect(await credits(A)).toBe(60);
		expect(await ledger(A)).toBe(3);
		expect(
			await GameEventModel.countDocuments({ type: "debug.testGrant" })
		).toBe(3);
	});

	test("a lost response is replayed as duplicate (balance and ledger asserted)", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		sim.emit("debug.testGrant", A, { cents: 70 });
		await sim.flush({ dropResponse: true });
		expect(sim.outbox).toHaveLength(2);
		const { results } = await sim.flush();
		expect([...results.values()].map((r) => r.status)).toEqual([
			"duplicate",
			"duplicate",
		]);
		expect(sim.outbox).toHaveLength(0);
		expect(await credits(A)).toBe(70);
		expect(await ledger(A)).toBe(1);
	});

	test("a rebooted plugin replaying its whole outbox applies nothing twice", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		sim.emit("debug.testGrant", A, { cents: 5 });
		sim.emit("debug.testGrant", A, { cents: 6 });
		const body = sim.batchBody(sim.outbox);
		await sim.flush();
		sim.reboot();
		const replay = await sim.postBatch({
			...body,
			server: { ...body.server, bootId: sim.state.bootId },
		});
		expect(replay.status).toBe(200);
		expect(replay.body?.results.map((r) => r.status)).toEqual([
			"duplicate",
			"duplicate",
			"duplicate",
		]);
		expect(await credits(A)).toBe(11);
	});

	test("same id with a different payload, steamId or occurredAt → rejected CONFLICT", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		const row = sim.emit("debug.testGrant", A, { cents: 100 });
		await sim.flush();
		const env = sim.envelope(row);
		const variants = [
			{ ...env, payload: { cents: 999 } },
			{ ...env, occurredAt: env.occurredAt - 1 },
			{ ...env, steamId: B },
		];
		for (const variant of variants) {
			// biome-ignore lint/performance/noAwaitInLoops: one variant per request
			const res = await sim.postBatch({
				events: [variant],
				server: sim.batchBody([]).server,
			});
			expect(res.body?.results[0]).toMatchObject({
				code: "CONFLICT",
				status: "rejected",
			});
		}
		expect(await credits(A)).toBe(100);
	});
});

describe("counters and the per-player chain", () => {
	test("out-of-order counter batches: GAP retries, then the totals equal the sum", async () => {
		const sim = await createSimServer(app, { devSteamIds: [A], trust: "dev" });
		sim.connect(A);
		await sim.flush();
		for (const d of [3, 4, 5]) {
			sim.counter(A, "debug:kills", d);
			sim.flushCounters(A);
		}
		const first = await sim.flush({ order: "reverse", split: 1 });
		const statuses = first.responses.map((r) => r.body?.results[0]);
		expect(statuses[0]).toMatchObject({ code: "GAP", status: "retry" });
		expect(statuses[1]).toMatchObject({ code: "GAP", status: "retry" });
		expect(statuses[2]?.status).toBe("applied");
		await sim.drain();
		expect(sim.outbox).toHaveLength(0);
		const state = await GamePlayerStateModel.findOne({ steamId: A }).lean<{
			debugCounters?: Record<string, number>;
		}>();
		expect(state?.debugCounters?.kills).toBe(12);
	});

	test("a retry blocks the player's later events in the same batch (BLOCKED_BY_PREVIOUS)", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const lost = sim.skipSeq(A);
		const a = sim.emit("debug.testGrant", A, { cents: 1 });
		const b = sim.emit("debug.testGrant", A, { cents: 2 });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(a.seq))).toMatchObject({
			code: "GAP",
			status: "retry",
		});
		expect(results.get(sim.eventId(b.seq))).toMatchObject({
			code: "BLOCKED_BY_PREVIOUS",
			status: "retry",
		});
		expect(lost).toBeLessThan(a.seq);
		expect(await credits(A)).toBe(0);
	});

	test("a predecessor lost for more than 15 min is skipped and audited", async () => {
		const sim = await createSimServer(app);
		const now = Math.floor(Date.now() / 1000);
		// The install has been known for an hour (a fresh install may not backdate).
		await GameInstallModel.create({
			bootHistory: [
				{
					bootId: sim.state.bootId,
					firstSeenAt: new Date(),
					lastSeenAt: new Date(),
				},
			],
			firstSeenAt: new Date(Date.now() - 3_600_000),
			installId: sim.installId,
			lastBootId: sim.state.bootId,
			serverId: sim.serverId,
		});
		sim.connect(A, "A", now - 20 * 60);
		await sim.flush();
		sim.skipSeq(A);
		const row = sim.emit(
			"debug.testGrant",
			A,
			{ cents: 9 },
			{ occurredAt: now - 16 * 60 }
		);
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row.seq))?.status).toBe("applied");
		const stored = await GameEventModel.findOne({ seq: row.seq }).lean();
		expect(stored?.gapSkipped).toBe(true);
	});
});

describe("fault injection and the error adapter", () => {
	test("a handler failing after composed writes leaves no event and no stray documents; the retry applies once", async () => {
		const sim = await createSimServer(app);
		await StoreItemModel.create({ name: "Fault Item" });
		sim.connect(A);
		await sim.flush();
		const row = sim.emit("debug.testFault", A, { mode: "afterWrites" });
		const before = {
			credits: await credits(A),
			items: await InventoryItemModel.countDocuments({}),
			ledger: await ledger(A),
			notifications: await NotificationModel.countDocuments({}),
		};
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row.seq))).toMatchObject({
			code: "INTERNAL",
			status: "retry",
		});
		expect(await GameEventModel.exists({ seq: row.seq })).toBeNull();
		expect(
			await GameEventAttemptModel.findOne({ seq: row.seq }).lean()
		).toMatchObject({
			attempts: 1,
		});
		expect({
			credits: await credits(A),
			items: await InventoryItemModel.countDocuments({}),
			ledger: await ledger(A),
			notifications: await NotificationModel.countDocuments({}),
		}).toEqual(before);

		faults.failAfterWrites = false;
		const retry = await sim.flush();
		expect(retry.results.get(sim.eventId(row.seq))?.status).toBe("applied");
		await sim.flush({ duplicate: true, only: () => true });
		expect(await credits(A)).toBe(500);
		expect(await ledger(A)).toBe(1);
		expect(await InventoryItemModel.countDocuments({})).toBe(1);
		expect(await NotificationModel.countDocuments({})).toBe(1);
	});

	test("business errors are rejected on the first attempt and never block the next event", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		const insufficient = sim.emit("debug.testFault", A, {
			mode: "insufficient",
		});
		const favourite = sim.emit("debug.testFault", A, { mode: "inventory" });
		const next = sim.emit("debug.testGrant", A, { cents: 3 });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(insufficient.seq))).toMatchObject({
			code: "INSUFFICIENT_FUNDS",
			status: "rejected",
		});
		expect(results.get(sim.eventId(favourite.seq))).toMatchObject({
			code: "FAVOURITE",
			status: "rejected",
		});
		expect(results.get(sim.eventId(next.seq))?.status).toBe("applied");
		// Rejections are stored: a replay answers the same.
		const again = await sim.postBatch(sim.batchBody([insufficient]));
		expect(again.body?.results[0]).toMatchObject({
			code: "INSUFFICIENT_FUNDS",
			original: "rejected",
			status: "duplicate",
		});
		expect(await credits(A)).toBe(3);
	});
});

describe("envelopes, limits and rate windows", () => {
	test("a bad event is rejected INVALID_ENVELOPE without failing the batch; a bad shell is 400", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		const good = sim.emit("debug.testGrant", A, { cents: 4 });
		const body = sim.batchBody(sim.outbox);
		body.events.push({ ...body.events[1], id: "nope", seq: -1 } as never);
		const res = await sim.postBatch(body);
		expect(res.status).toBe(200);
		expect(res.body?.results[2]).toMatchObject({
			code: "INVALID_ENVELOPE",
			status: "rejected",
		});
		expect(res.body?.results[1]).toMatchObject({
			id: sim.eventId(good.seq),
			status: "applied",
		});
		const bad = await sim.request("POST", "/events:batch", { events: "x" });
		expect(bad.status).toBe(400);
	});

	test("unknown types and oversized payloads are rejected per event", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		const unknown = sim.emit("nope.what", A, {});
		const big = sim.emit("debug.testGrant", A, {
			cents: 1,
			pad: "x".repeat(9000),
		});
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(unknown.seq))?.code).toBe("UNKNOWN_TYPE");
		expect(results.get(sim.eventId(big.seq))?.code).toBe("PAYLOAD_TOO_LARGE");
	});

	test("body limit (413 before parsing) and the 200-event cap", async () => {
		const sim = await createSimServer(app);
		const huge = await sim.app.request("/api/game/v1/events:batch", {
			body: "x".repeat(300 * 1024),
			headers: {
				authorization: `Bearer ${sim.token}`,
				"content-type": "application/json",
			},
			method: "POST",
		});
		expect(huge.status).toBe(413);
		const many = sim.batchBody([]);
		const tooMany = await sim.postBatch({
			...many,
			events: Array.from({ length: 201 }, () => ({})),
		});
		expect(tooMany.status).toBe(413);
	});

	test("a server over its event budget gets 429 RATE_LIMITED with Retry-After (global onError)", async () => {
		const sim = await createSimServer(app);
		const now = Date.now();
		const window = new Date(Math.floor(now / 60_000) * 60_000);
		await GameRateWindowModel.create({
			count: LIMITS.eventsPerServerPerMinute,
			expiresAt: new Date(window.getTime() + 3_600_000),
			key: `ev:${sim.serverId}`,
			window,
		});
		sim.connect(A);
		const res = await sim.request(
			"POST",
			"/events:batch",
			sim.batchBody(sim.outbox)
		);
		expect(res.status).toBe(429);
		expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			"RATE_LIMITED"
		);
	});

	test("per-player rate windows count applied events only (duplicates never consume them)", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		// One minute for all three, also when the clock starts a new one meanwhile.
		const at = { occurredAt: sim.now() };
		const r1 = sim.emit("debug.testLimited", A, { n: 1 }, at);
		await sim.flush();
		// Replays of r1 must not consume the window.
		await sim.postBatch(sim.batchBody([r1]));
		await sim.postBatch(sim.batchBody([r1]));
		const r2 = sim.emit("debug.testLimited", A, { n: 2 }, at);
		const r3 = sim.emit("debug.testLimited", A, { n: 3 }, at);
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(r2.seq))?.status).toBe("applied");
		expect(results.get(sim.eventId(r3.seq))).toMatchObject({
			code: "RATE_LIMITED",
			status: "rejected",
		});
	});
});
