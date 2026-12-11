// Regression tests of the r4 contract findings: payloads MongoDB cannot store
// (NUL / `$` keys, deep nesting) never fail a batch, raw `occurredAt` values
// outside the Date range, the UTF-8 payload limit and terminal payload
// storage, lone surrogates in echoed results, and the `newUsers` budget (0
// forbids; a breach rejects and alerts without suspending).
import { beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";

import { GameAlertModel, GameEventModel, GameServerModel } from "@hype/db";
import {
	EventEnvelopeSchema,
	LIMITS,
	payloadStorageProblem,
	toWellFormedJson,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { registerTestEvents } from "../testing/fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";
import { budgetMeter, wouldBreach } from "./budgets";
import type { GameServerCtx } from "./types";

const A = "76561198000004321";
const B = "76561198000000001";
const C = "76561198000000002";
const D = "76561198000000003";

let app: App;

beforeAll(async () => {
	app = await setupGameTests();
	registerTestEvents();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/** `{ a: { a: … 1 } }` nested `depth` levels. */
function nested(depth: number): Record<string, unknown> {
	let value: unknown = 1;
	for (let i = 0; i < depth; i += 1) {
		value = { a: value };
	}
	return value as Record<string, unknown>;
}

async function devSim(): Promise<SimServer> {
	const sim = await createSimServer(app, {
		devSteamIds: [A, B, C, D],
		trust: "dev",
	});
	sim.connect(A);
	const { results } = await sim.flush();
	expect([...results.values()].every((r) => r.status === "applied")).toBe(true);
	return sim;
}

describe("unstorable payloads (contract-unstorable-payload-500)", () => {
	test("payloadStorageProblem: NUL and $ keys, depth above the limit; arrays count", () => {
		expect(payloadStorageProblem({ data: "x\u0000y", n: 1 })).toBeNull();
		expect(payloadStorageProblem({ "a.b": 1 })).toBeNull();
		expect(payloadStorageProblem({ "\u0000": 1 })).toContain("NUL");
		expect(payloadStorageProblem({ x: [{ "a\u0000": 1 }] })).toContain("NUL");
		expect(payloadStorageProblem({ $where: "1" })).toContain("$");
		expect(payloadStorageProblem(nested(LIMITS.maxPayloadDepth))).toBeNull();
		expect(payloadStorageProblem(nested(LIMITS.maxPayloadDepth + 1))).toContain(
			"nesting"
		);
		// Never walks past the limit (a 100 000-deep value is cheap to refuse).
		expect(payloadStorageProblem(nested(100_000))).toContain("nesting");
	});

	for (const [label, payload] of [
		["a NUL key", { "\u0000": 1 }],
		["a $-key", { $where: "1", data: "x", n: 1 }],
		["nesting 200", { data: "x", deep: nested(200), n: 1 }],
		["nesting 101", { data: "x", deep: nested(101), n: 1 }],
	] as const) {
		for (const type of ["no.such.type", "debug.echo"]) {
			test(`${type} with ${label} next to a valid event: 200, valid applied, poison rejected, replay duplicate`, async () => {
				const sim = await devSim();
				const good = sim.emit("debug.echo", A, { data: "good", n: 1 });
				const poison = sim.emit(type, A, { ...payload });
				poison.prevSeq = null;
				const body = sim.batchBody([good, poison]);
				const statuses: number[] = [];
				const replies: Awaited<ReturnType<SimServer["postBatch"]>>[] = [];
				for (let i = 0; i < 3; i += 1) {
					// biome-ignore lint/performance/noAwaitInLoops: plugin-style resend
					const reply = await sim.postBatch(body);
					statuses.push(reply.status);
					replies.push(reply);
				}
				expect(statuses).toEqual([200, 200, 200]);
				const [first, second] = replies;
				expect(first?.body?.results[0]).toMatchObject({
					result: { data: "good", n: 1 },
					status: "applied",
				});
				expect(first?.body?.results[1]).toMatchObject({
					code: "INVALID_ENVELOPE",
					status: "rejected",
				});
				expect(second?.body?.results[0]).toMatchObject({
					original: "applied",
					status: "duplicate",
				});
				expect(second?.body?.results[1]).toMatchObject({
					original: "rejected",
					status: "duplicate",
				});
				expect(
					await GameEventModel.countDocuments({
						eventId: sim.eventId(good.seq),
					})
				).toBe(1);
				const row = await GameEventModel.findOne({
					eventId: sim.eventId(poison.seq),
				}).lean();
				expect(row?.status).toBe("rejected");
				expect(row?.payload).toBeUndefined();
			});
		}
	}

	test("an applied row stores the parsed payload (unknown keys stripped)", async () => {
		const sim = await devSim();
		const row = sim.emit("debug.echo", A, { data: "x", extra: "y", n: 2 });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row.seq))?.status).toBe("applied");
		const stored = await GameEventModel.findOne({
			eventId: sim.eventId(row.seq),
		}).lean();
		expect(stored?.payload).toEqual({ data: "x", n: 2 });
	});

	test("a terminal row that can not be stored is stored again without payload: every event gets an answer", async () => {
		const sim = await devSim();
		const row = sim.emit("no.such.type", A, { x: 1 });
		const create = spyOn(GameEventModel, "create").mockImplementationOnce((() =>
			Promise.reject(new Error("simulated BSON failure"))) as never);
		try {
			const { responses, results } = await sim.flush();
			expect(responses[0]?.status).toBe(200);
			expect(results.get(sim.eventId(row.seq))).toMatchObject({
				code: "UNKNOWN_TYPE",
				status: "rejected",
			});
		} finally {
			create.mockRestore();
		}
		const stored = await GameEventModel.findOne({
			eventId: sim.eventId(row.seq),
		}).lean();
		expect(stored?.status).toBe("rejected");
		expect(stored?.payload).toBeUndefined();
		expect(stored?.payloadHash).toBeString();
	});
});

describe("raw occurredAt of an invalid envelope (contract-raw-occurredAt-500)", () => {
	for (const occurredAt of [
		Number.MAX_SAFE_INTEGER,
		1e20,
		-1e20,
		4_102_444_801,
		-1,
	]) {
		test(`occurredAt=${occurredAt} → 200, rejected INVALID_ENVELOPE stored at receivedAt, replay duplicate`, async () => {
			const sim = await devSim();
			const row = sim.emit("debug.echo", A, { data: "x", n: 1 });
			const env = { ...sim.envelope(row), occurredAt, steamId: "bad" };
			const body = { ...sim.batchBody([row]), events: [env] };
			const before = Date.now();
			const first = await sim.postBatch(body);
			expect(first.status).toBe(200);
			expect(first.body?.results[0]).toMatchObject({
				code: "INVALID_ENVELOPE",
				status: "rejected",
			});
			const stored = await GameEventModel.findOne({
				eventId: sim.eventId(row.seq),
			}).lean();
			const at = stored?.occurredAt?.getTime() ?? 0;
			expect(at).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000);
			expect(Number.isFinite(stored?.expiresAt?.getTime())).toBe(true);
			const second = await sim.postBatch(body);
			expect(second.status).toBe(200);
			expect(second.body?.results[0]).toMatchObject({
				original: "rejected",
				status: "duplicate",
			});
		});
	}

	test("a valid raw occurredAt is kept", async () => {
		const sim = await devSim();
		const row = sim.emit("debug.echo", A, { data: "x", n: 1 });
		const env = { ...sim.envelope(row), steamId: "bad" };
		await sim.postBatch({ ...sim.batchBody([row]), events: [env] });
		const stored = await GameEventModel.findOne({
			eventId: sim.eventId(row.seq),
		}).lean();
		expect(stored?.occurredAt?.getTime()).toBe(row.occurredAt * 1000);
	});
});

describe("payload size in UTF-8 bytes (contract-payload-limit-utf16-not-bytes)", () => {
	test("a payload under the limit in UTF-16 units but over it in bytes is PAYLOAD_TOO_LARGE and not stored", async () => {
		const sim = await devSim();
		// 3000 × '€' = 3000 UTF-16 units, 9000 UTF-8 bytes.
		const big = sim.emit("debug.echo", A, {
			data: "x",
			n: 1,
			pad: "€".repeat(3000),
		});
		const ascii = sim.emit("debug.echo", A, {
			data: "x",
			n: 1,
			pad: "a".repeat(9000),
		});
		const unknown = sim.emit("no.such.type", A, { pad: "a".repeat(9000) });
		const { results } = await sim.flush();
		for (const row of [big, ascii]) {
			expect(results.get(sim.eventId(row.seq))).toMatchObject({
				code: "PAYLOAD_TOO_LARGE",
				status: "rejected",
			});
		}
		expect(results.get(sim.eventId(unknown.seq))?.code).toBe("UNKNOWN_TYPE");
		const rows = await GameEventModel.find({
			eventId: { $in: [big, ascii, unknown].map((r) => sim.eventId(r.seq)) },
		}).lean();
		expect(rows).toHaveLength(3);
		for (const row of rows) {
			expect(row.payload).toBeUndefined();
			expect(row.payloadHash).toBeString();
		}
	});

	test("a small rejected payload is still kept for debugging", async () => {
		const sim = await devSim();
		const row = sim.emit("no.such.type", A, { x: 1 });
		await sim.flush();
		const stored = await GameEventModel.findOne({
			eventId: sim.eventId(row.seq),
		}).lean();
		expect(stored?.payload).toEqual({ x: 1 });
	});
});

describe("lone surrogates (contract-lone-surrogate-duplicate-mismatch)", () => {
	test("toWellFormedJson replaces lone surrogates in strings and keys, keeps identity otherwise", () => {
		const ok = { a: ["x", { b: "😀" }] };
		expect(toWellFormedJson(ok)).toBe(ok);
		const lone: Record<string, unknown> = { "\uD800k": ["\uDC00"] };
		expect(toWellFormedJson(lone)).toEqual({ "\uFFFDk": ["\uFFFD"] });
		const env = EventEnvelopeSchema.parse({
			id: "00000000-0000-4000-8000-000000000000:1",
			occurredAt: 1,
			payload: { data: "a\uD800" },
			prevSeq: null,
			seq: 1,
			sessionId: null,
			steamId: null,
			type: "x.y",
			v: 1,
		});
		expect(env.payload).toEqual({ data: "a\uFFFD" });
	});

	test("the applied result, the stored result and the duplicate answer agree", async () => {
		const sim = await devSim();
		const row = sim.emit("debug.echo", A, { data: "\uD800", n: 5 });
		const body = sim.batchBody([row]);
		const first = await sim.postBatch(body);
		const second = await sim.postBatch(body);
		expect(first.body?.results[0]).toMatchObject({
			result: { data: "\uFFFD", n: 5 },
			status: "applied",
		});
		expect(second.body?.results[0]).toMatchObject({
			original: "applied",
			status: "duplicate",
		});
		expect(JSON.stringify(second.body?.results[0]?.result)).toBe(
			JSON.stringify(first.body?.results[0]?.result)
		);
	});
});

describe("newUsers budget (contract-newusers-budget-zero-and-suspend)", () => {
	const ctx = (budgets: Partial<GameServerCtx["budgets"]>) =>
		({
			budgets: { newUsers: 10, xpOut: 10, ...budgets },
		}) as unknown as GameServerCtx;

	test("a limit of 0 forbids in wouldBreach and budgetMeter alike", () => {
		expect(wouldBreach(ctx({ newUsers: 0 }), {}, "newUsers", 1)).toBe(true);
		expect(() => budgetMeter(ctx({ xpOut: 0 }), {}).add("xpOut", 1)).toThrow(
			"xpOut budget exceeded"
		);
		expect(
			wouldBreach(ctx({ newUsers: 2 }), { newUsers: 1 }, "newUsers", 1)
		).toBe(false);
		expect(
			wouldBreach(ctx({ newUsers: 2 }), { newUsers: 2 }, "newUsers", 1)
		).toBe(true);
	});

	test("newUsers = 0 rejects every first-time player (not unlimited) and does not suspend", async () => {
		const sim = await createSimServer(app);
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { "budgets.newUsers": 0 } }
		);
		const s = sim.connect(A);
		const { results } = await sim.flush();
		expect(results.get(s)).toMatchObject({
			code: "BUDGET_EXCEEDED",
			status: "rejected",
		});
		const server = await GameServerModel.findById(sim.serverId).lean();
		expect(server?.suspendedAt ?? null).toBeNull();
	});

	test("a breach rejects the extra new players, alerts once, keeps the token and value events working", async () => {
		const sim = await createSimServer(app);
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { "budgets.newUsers": 2 } }
		);
		const sessions = [A, B, C, D].map((id) => sim.connect(id));
		await sim.heartbeat();
		const { results } = await sim.flush();
		const codes = sessions.map((s) => results.get(s)?.code ?? "applied");
		expect(codes.filter((c) => c === "applied")).toHaveLength(2);
		expect(codes.filter((c) => c === "BUDGET_EXCEEDED")).toHaveLength(2);
		expect((await sim.request("GET", "/ping")).status).toBe(200);
		expect(
			await GameAlertModel.countDocuments({
				kind: "budgetExceeded",
				serverId: sim.serverId,
			})
		).toBe(1);
		// A used-up newUsers hour never blocks a value event of a known player.
		const known = [A, B, C, D].find((_, i) => codes[i] === "applied") as string;
		const grant = sim.emit("debug.testGrant", known, { cents: 5 });
		const r = await sim.flush({ only: (row) => row.seq === grant.seq });
		expect(r.results.get(sim.eventId(grant.seq))?.status).toBe("applied");
	});
});
