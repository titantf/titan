import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { DomainError, errorBody, isDomainError } from "@hype/contracts/errors";
import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import { IdempotencyRecordModel, mongoose } from "@hype/db";
import {
	isCommitOutcomeUnknown,
	setDefaultCommitBudget,
	withTransaction,
} from "@hype/db/lib/tx";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";
import type { AppEnv } from "./http";
import { idempotent } from "./idempotency";

const DB_URL = SERVER_TEST_DB_URL;

let executions = 0;

function buildApp() {
	const app = new Hono<AppEnv>();
	app.use(async (c, next) => {
		const id = c.req.header("x-test-user");
		c.set(
			"user",
			id
				? ({ id } as unknown as NonNullable<AppEnv["Variables"]["user"]>)
				: null
		);
		await next();
	});
	app.post("/things/:id", idempotent(), async (c) => {
		const body = (await c.req.json()) as { slow?: boolean; fail?: string };
		if (body.slow) {
			await new Promise((resolve) => setTimeout(resolve, 150));
		}
		if (body.fail === "throw") {
			throw new Error("boom");
		}
		if (body.fail === "500") {
			return c.json(errorBody("UPSTREAM", "Down"), 503);
		}
		if (body.fail === "unclear") {
			executions += 1;
			c.set("keepAnswer", true);
			throw new DomainError(503, "UNCLEAR", "It may have happened");
		}
		executions += 1;
		return c.json({ execution: executions, id: c.req.param("id") }, 201);
	});
	app.post("/big", idempotent({ maxStoredBytes: 64 }), (c) => {
		executions += 1;
		return c.json({ execution: executions, filler: "x".repeat(256) }, 201);
	});
	// Its success holds a secret, so that body is never stored.
	app.post("/secret", idempotent({ maxStoredBytes: 0 }), async (c) => {
		const { name } = (await c.req.json()) as { name: string };
		executions += 1;
		return name === "taken"
			? c.json(errorBody("NAME_NOT_ALLOWED", "Pick another name"), 400)
			: c.json({ secret: "s3cret-answer" }, 201);
	});
	// A mutation in a transaction: one effect row per run.
	app.post("/tx/:id", idempotent({ leaseMs: 300 }), async (c) => {
		const body = (await c.req.json()) as { slowMs?: number };
		const key = c.req.header("idempotency-key");
		await withTransaction(async (session) => {
			await effects().insertOne({ at: new Date(), key }, { session });
			if (body.slowMs) {
				await new Promise((resolve) => setTimeout(resolve, body.slowMs));
			}
		});
		return c.json({ ok: true }, 201);
	});
	app.post("/optional", idempotent({ required: false }), (c) =>
		c.json({ ok: true })
	);
	app.post(
		"/lines/:id",
		idempotent({
			key: (c) => c.req.param("id"),
			subject: (c) => `p:${c.req.header("x-test-user")}`,
		}),
		(c) => {
			executions += 1;
			return c.json({ execution: executions });
		}
	);
	app.get("/things", idempotent(), (c) => c.json({ ok: true }));
	app.onError((err, c) => {
		if (isCommitOutcomeUnknown(err)) {
			return c.json(errorBody("OUTCOME_UNKNOWN", err.message), 503);
		}
		return isDomainError(err)
			? c.json(
					errorBody(err.code, err.message),
					err.status as ContentfulStatusCode
				)
			: c.json(errorBody("INTERNAL_ERROR", err.message), 500);
	});
	return app;
}

const effects = () =>
	mongoose.connection.collection<{ at: Date; key?: string }>("idem_effects");
const effectsOf = (key: string) => effects().countDocuments({ key });

const app = buildApp();

interface Body {
	error: { code: string };
	execution: number;
}
const read = async (res: Response | undefined) => (await res?.json()) as Body;

const post = (
	path: string,
	body: unknown,
	{ key, user = "u1" }: { key?: string; user?: string } = {}
) => {
	const headers: Record<string, string> = {
		"content-type": "application/json",
		"x-test-user": user,
	};
	if (key) {
		headers["idempotency-key"] = key;
	}
	return app.request(path, {
		body: JSON.stringify(body),
		headers,
		method: "POST",
	});
};

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await IdempotencyRecordModel.init();
	await IdempotencyRecordModel.createCollection();
	await mongoose.connection.createCollection("idem_effects");
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("idempotent()", () => {
	test("requires a UUID key on opted-in mutations", async () => {
		const missing = await post("/things/a", {});
		expect(missing.status).toBe(400);
		expect((await read(missing)).error.code).toBe("IDEMPOTENCY_KEY_REQUIRED");

		const invalid = await post("/things/a", {}, { key: "nope" });
		expect(invalid.status).toBe(400);
		expect((await read(invalid)).error.code).toBe("IDEMPOTENCY_KEY_INVALID");
	});

	test("GET and optional routes pass through", async () => {
		expect((await app.request("/things")).status).toBe(200);
		expect((await post("/optional", {})).status).toBe(200);
	});

	test("replays the stored response for an exact retry", async () => {
		const key = crypto.randomUUID();
		const first = await post("/things/a", { n: 1 }, { key });
		expect(first.status).toBe(201);
		const firstBody = await first.json();

		const second = await post("/things/a", { n: 1 }, { key });
		expect(second.status).toBe(201);
		expect(second.headers.get("idempotent-replayed")).toBe("true");
		expect(await second.json()).toEqual(firstBody);

		const record = await IdempotencyRecordModel.findOne({ key }).lean();
		expect(record?.state).toBe("done");
		expect(record?.scope).toBe("POST /things/:id");
		expect(record?.subject).toBe("u:u1");
		expect(record?.expiresAt.getTime()).toBeGreaterThan(
			Date.now() + 23 * 3600 * 1000
		);
	});

	test("rejects the same key with a different payload or path", async () => {
		const key = crypto.randomUUID();
		expect((await post("/things/a", { n: 1 }, { key })).status).toBe(201);

		const otherBody = await post("/things/a", { n: 2 }, { key });
		expect(otherBody.status).toBe(409);
		expect((await read(otherBody)).error.code).toBe("IDEMPOTENCY_KEY_REUSED");

		const otherPath = await post("/things/b", { n: 1 }, { key });
		expect(otherPath.status).toBe(409);
	});

	test("a route can take the key from its path", async () => {
		const [key, other] = [crypto.randomUUID(), crypto.randomUUID()];
		const first = await read(await post(`/lines/${key}`, { n: 1 }));
		const retry = await read(await post(`/lines/${key}`, { n: 1 }));
		const next = await read(await post(`/lines/${other}`, { n: 1 }));
		expect(retry.execution).toBe(first.execution);
		expect(next.execution).toBe(first.execution + 1);
		expect((await post("/lines/1", {})).status).toBe(400);
	});

	test("keys are scoped per user", async () => {
		const key = crypto.randomUUID();
		const a = await read(await post("/things/a", {}, { key, user: "ua" }));
		const b = await read(await post("/things/a", {}, { key, user: "ub" }));
		expect(a.execution).not.toBe(b.execution);
	});

	test("concurrent duplicates run once; the loser gets IN_PROGRESS", async () => {
		const key = crypto.randomUUID();
		const before = executions;
		const responses = await Promise.all([
			post("/things/a", { slow: true }, { key }),
			post("/things/a", { slow: true }, { key }),
			post("/things/a", { slow: true }, { key }),
		]);
		const statuses = responses.map((r) => r.status).sort();
		expect(statuses).toEqual([201, 409, 409]);
		const conflict = responses.find((r) => r.status === 409);
		expect((await read(conflict)).error.code).toBe("IN_PROGRESS");
		expect(executions).toBe(before + 1);

		const replayed = await post("/things/a", { slow: true }, { key });
		expect(replayed.status).toBe(201);
		expect(executions).toBe(before + 1);
	});

	test("failures release the key so the same key can be retried", async () => {
		const key = crypto.randomUUID();
		expect((await post("/things/a", { fail: "throw" }, { key })).status).toBe(
			500
		);
		expect(await IdempotencyRecordModel.countDocuments({ key })).toBe(0);

		const key2 = crypto.randomUUID();
		expect(
			(await post("/things/a", { fail: "500" }, { key: key2 })).status
		).toBe(503);
		expect(await IdempotencyRecordModel.countDocuments({ key: key2 })).toBe(0);
	});

	test("a failure that may have happened is stored: the same key never runs it again", async () => {
		const key = crypto.randomUUID();
		const before = executions;
		const first = await post("/things/a", { fail: "unclear" }, { key });
		expect(first.status).toBe(503);
		const retry = await post("/things/a", { fail: "unclear" }, { key });
		expect(retry.status).toBe(503);
		expect(retry.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect((await read(retry)).error.code).toBe("UNCLEAR");
		expect(executions).toBe(before + 1);
	});

	test("a success too large to store is never re-run: a retry gets 409 IDEMPOTENT_REPLAY_UNAVAILABLE", async () => {
		const key = crypto.randomUUID();
		const before = executions;
		const first = await post("/big", {}, { key });
		expect(first.status).toBe(201);
		expect(executions).toBe(before + 1);

		const retry = await post("/big", {}, { key });
		expect(retry.status).toBe(409);
		expect(retry.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		const body = (await retry.json()) as {
			error: { code: string; details: { status: number } };
		};
		expect(body.error.code).toBe("IDEMPOTENT_REPLAY_UNAVAILABLE");
		expect(body.error.details.status).toBe(201);
		expect(executions).toBe(before + 1);
		// A different key is a new request and runs normally.
		expect((await post("/big", {}, { key: crypto.randomUUID() })).status).toBe(
			201
		);
		expect(executions).toBe(before + 2);
	});

	test("a refusal is replayed as that refusal where the answer is never stored", async () => {
		const key = crypto.randomUUID();
		const before = executions;
		const first = await post("/secret", { name: "taken" }, { key });
		expect(first.status).toBe(400);
		const retry = await post("/secret", { name: "taken" }, { key });
		expect(retry.status).toBe(400);
		expect(retry.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect((await read(retry)).error.code).toBe("NAME_NOT_ALLOWED");
		expect(executions).toBe(before + 1);

		// The success still leaves nothing of the secret behind.
		const made = crypto.randomUUID();
		const success = await post("/secret", { name: "free" }, { key: made });
		expect(success.status).toBe(201);
		const again = await post("/secret", { name: "free" }, { key: made });
		expect(again.status).toBe(409);
		const { error } = await read(again);
		expect(error.code).toBe("IDEMPOTENT_REPLAY_UNAVAILABLE");
		const stored = await IdempotencyRecordModel.find({ key: made }).lean();
		expect(JSON.stringify(stored)).not.toContain("s3cret-answer");
	});

	test("a record released between the insert and the read → 409 IN_PROGRESS + Retry-After", async () => {
		const create = spyOn(
			IdempotencyRecordModel,
			"create"
		).mockImplementationOnce((() => Promise.reject({ code: 11_000 })) as never);
		try {
			const before = executions;
			const res = await post("/things/race", {}, { key: crypto.randomUUID() });
			expect(res.status).toBe(409);
			expect(res.headers.get("retry-after")).toBe("1");
			expect((await read(res)).error.code).toBe("IN_PROGRESS");
			expect(executions).toBe(before);
		} finally {
			create.mockRestore();
		}
	});

	test("an abandoned pending record can be taken over after its lease", async () => {
		const key = crypto.randomUUID();
		// Simulate a crashed worker: compute the hash by doing a first run, then
		// reset the record to pending with an expired lease.
		await post("/things/a", { n: 9 }, { key });
		await IdempotencyRecordModel.updateOne(
			{ key },
			{
				$set: { lockedUntil: new Date(Date.now() - 1000), state: "pending" },
				$unset: { body: 1, status: 1 },
			}
		);
		const before = executions;
		const retry = await post("/things/a", { n: 9 }, { key });
		expect(retry.status).toBe(201);
		expect(executions).toBe(before + 1);
	});
});

const commitResultUnknown = () =>
	Object.assign(new Error("chaos: commit acknowledgement lost"), {
		errorLabels: ["UnknownTransactionCommitResult"],
	});
const { ClientSession } = mongoose.mongo;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("idempotent() + transactions (chaos-01 / chaos-02)", () => {
	test("commit applied but its ack lost → 503 OUTCOME_UNKNOWN; the same-key retry never runs it again", async () => {
		const restoreBudget = setDefaultCommitBudget(200);
		const original = ClientSession.prototype.commitTransaction;
		const commit = spyOn(
			ClientSession.prototype,
			"commitTransaction"
		).mockImplementation(async function (
			this: InstanceType<typeof ClientSession>
		) {
			await original.call(this);
			throw commitResultUnknown();
		} as never);
		const key = crypto.randomUUID();
		try {
			const first = await post("/tx/a", {}, { key });
			expect(first.status).toBe(503);
			expect((await read(first)).error.code).toBe("OUTCOME_UNKNOWN");
		} finally {
			commit.mockRestore();
			restoreBudget();
		}
		expect((await IdempotencyRecordModel.findOne({ key }).lean())?.state).toBe(
			"committed"
		);
		const retry = await post("/tx/a", {}, { key });
		expect(retry.status).toBe(409);
		expect((await read(retry)).error.code).toBe(
			"IDEMPOTENT_REPLAY_UNAVAILABLE"
		);
		expect(await effectsOf(key)).toBe(1);
	});

	test("commit never applied, outcome unknown → the retry takes over at once and runs once", async () => {
		const restoreBudget = setDefaultCommitBudget(200);
		const commit = spyOn(
			ClientSession.prototype,
			"commitTransaction"
		).mockImplementation((() =>
			Promise.reject(commitResultUnknown())) as never);
		const key = crypto.randomUUID();
		try {
			expect((await post("/tx/a", {}, { key })).status).toBe(503);
		} finally {
			commit.mockRestore();
			restoreBudget();
		}
		expect(await effectsOf(key)).toBe(0);
		const retry = await post("/tx/a", {}, { key });
		expect(retry.status).toBe(201);
		expect(await effectsOf(key)).toBe(1);
	});

	test("storing the response fails after the commit → the client still gets the 201; retries never re-run", async () => {
		const original = IdempotencyRecordModel.updateOne.bind(
			IdempotencyRecordModel
		);
		const update = spyOn(
			IdempotencyRecordModel,
			"updateOne"
		).mockImplementation(((
			filter: never,
			change: never,
			options?: { session?: unknown }
		) =>
			options?.session
				? original(filter, change, options as never)
				: Promise.reject(new Error("chaos: settle write failed"))) as never);
		const key = crypto.randomUUID();
		try {
			const first = await post("/tx/a", {}, { key });
			expect(first.status).toBe(201);
			expect(await first.json()).toEqual({ ok: true });
		} finally {
			update.mockRestore();
		}
		const record = await IdempotencyRecordModel.findOne({ key }).lean();
		expect(record?.state).toBe("committed");
		// Within the lease: still "in progress"; after it: done, not re-run.
		await IdempotencyRecordModel.updateOne(
			{ key },
			{ $set: { lockedUntil: new Date(Date.now() + 60_000) } }
		);
		const early = await post("/tx/a", {}, { key });
		expect((await read(early)).error.code).toBe("IN_PROGRESS");
		await IdempotencyRecordModel.updateOne(
			{ key },
			{ $set: { lockedUntil: new Date(Date.now() - 1000) } }
		);
		const late = await post("/tx/a", {}, { key });
		expect(late.status).toBe(409);
		expect((await read(late)).error.code).toBe("IDEMPOTENT_REPLAY_UNAVAILABLE");
		expect(await effectsOf(key)).toBe(1);
	}, 15_000);

	test("a retry that takes over an expired lease fences the slow first worker", async () => {
		const key = crypto.randomUUID();
		const first = post("/tx/a", { slowMs: 700 }, { key });
		// Once the first worker holds the claim, expire its lease while it still
		// runs (no wall-clock race against the 300 ms lease under load).
		const until = Date.now() + 5000;
		const claimed = () =>
			IdempotencyRecordModel.exists({ key, state: "pending" });
		// biome-ignore lint/performance/noAwaitInLoops: polling for the claim
		while (!(await claimed()) && Date.now() < until) {
			await sleep(10);
		}
		await IdempotencyRecordModel.updateOne(
			{ key, state: "pending" },
			{ $set: { lockedUntil: new Date(Date.now() - 1000) } }
		);
		const second = post("/tx/a", { slowMs: 700 }, { key });
		const [a, b] = await Promise.all([first, second]);
		expect(a.status).toBe(409);
		expect((await read(a)).error.code).toBe("IN_PROGRESS");
		expect(b.status).toBe(201);
		expect(await effectsOf(key)).toBe(1);
		expect((await IdempotencyRecordModel.findOne({ key }).lean())?.state).toBe(
			"done"
		);
	}, 15_000);
});
