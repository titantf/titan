// The Effect foundation (lib/effect): error bridge to onError, the Hono
// adapter's interruption rule, transactions (retry labels, typed failures,
// commit hook, uninterruptible), promise wrappers, the test clock and the
// runtime lifecycle. Requires the local replica set (transactions).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createDb, mongoose } from "@hype/db";
import { runWithCommitHook } from "@hype/db/lib/tx";
import { InsufficientFunds } from "@hype/db/lib/wallet";
import { Cause, Effect, Exit, Fiber } from "effect";
import { Hono } from "hono";

import { testDatabaseUrl } from "../../testing/db";
import { HttpError } from "../errors";
import { resetHealth } from "../health";
import type { AppEnv } from "../http";
import { onError } from "../http";
import { createShutdown } from "../shutdown";
import { CurrentRequest } from "./context";
import { CLIENT_CLOSED_REQUEST, runEffect } from "./hono";
import { fromPromise, tryFromPromise } from "./promise";
import { appRuntime, disposeAppRuntime, runPromise } from "./runtime";
import { now, transaction } from "./services";
import { recordingLog, runTest, runTestExit, testLayer } from "./testing";

const DB_URL = testDatabaseUrl("effect");
const COLLECTION = "effect_probe";
const probe = () => mongoose.connection.collection(COLLECTION);
const count = (tag: string) => probe().countDocuments({ tag });

const sleep = (ms: number) =>
	Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

beforeAll(async () => {
	await createDb({ DATABASE_URL: DB_URL, NODE_ENV: "test" });
	await mongoose.connection.db?.createCollection(COLLECTION).catch(() => null);
}, 60_000);

afterAll(async () => {
	await mongoose.connection.db?.dropDatabase();
	await mongoose.disconnect();
}, 60_000);

/* ------------------------------ error bridge ------------------------------ */

function buildApp() {
	const logged: { kind: string; message: string }[] = [];
	const app = new Hono<AppEnv>();
	app.use(async (c, next) => {
		const log = {
			error: (e: Error) => logged.push({ kind: "error", message: e.message }),
			getContext: () => ({ requestId: "req-test-0001" }),
			set: () => undefined,
			warn: (message: string) => logged.push({ kind: "warn", message }),
		};
		c.set("log", log as unknown as AppEnv["Variables"]["log"]);
		await next();
	});
	const domain = () =>
		new HttpError(409, "ALREADY_DONE", "Already done.", { id: "x" });
	const writeConflict = () =>
		Object.assign(new Error("WriteConflict error"), {
			code: 112,
			codeName: "WriteConflict",
			errorLabels: ["TransientTransactionError"],
		});
	app.get("/throw/domain", () => {
		throw domain();
	});
	app.get("/effect/domain", async (c) =>
		c.json(await runEffect(c, Effect.fail(domain())))
	);
	app.get("/throw/defect", () => {
		throw new Error("boom");
	});
	app.get("/effect/defect", async (c) =>
		c.json(await runEffect(c, Effect.die(new Error("boom"))))
	);
	app.get("/throw/conflict", () => {
		throw writeConflict();
	});
	app.get("/effect/conflict", async (c) =>
		c.json(
			await runEffect(
				c,
				fromPromise(() => Promise.reject(writeConflict()))
			)
		)
	);
	app.get("/throw/funds", () => {
		throw new InsufficientFunds("credits", 500);
	});
	app.get("/effect/funds", async (c) =>
		c.json(
			await runEffect(
				c,
				tryFromPromise(
					() => Promise.reject(new InsufficientFunds("credits", 500)),
					(e): e is InsufficientFunds => e instanceof InsufficientFunds
				)
			)
		)
	);
	app.get("/effect/request", async (c) =>
		c.json(
			await runEffect(
				c,
				Effect.map(CurrentRequest, (r) => ({ requestId: r.requestId }))
			)
		)
	);
	app.onError(onError);
	return { app, logged };
}

describe("error bridge: an Effect failure renders exactly like a throw", () => {
	for (const kind of ["domain", "defect", "conflict", "funds"]) {
		test(kind, async () => {
			const { app, logged } = buildApp();
			const thrown = await app.request(`/throw/${kind}`);
			const thrownLog = logged.splice(0);
			const effect = await app.request(`/effect/${kind}`);
			expect(effect.status).toBe(thrown.status);
			expect(await effect.json()).toEqual(await thrown.json());
			expect([...effect.headers]).toEqual([...thrown.headers]);
			expect(logged).toEqual(thrownLog);
		});
	}

	test("CurrentRequest carries the request id", async () => {
		const { app } = buildApp();
		const res = await app.request("/effect/request");
		expect(await res.json()).toEqual({ requestId: "req-test-0001" });
	});
});

/* ------------------------------ interruption ------------------------------ */

function interruptApp(steps: string[], tag: string) {
	const app = new Hono<AppEnv>();
	app.use(async (c, next) => {
		const log = {
			error: () => undefined,
			getContext: () => ({}),
			set: () => undefined,
			warn: (message: string) => steps.push(`warn:${message}`),
		};
		c.set("log", log as unknown as AppEnv["Variables"]["log"]);
		await next();
	});
	// Read (interruptible) → transaction (slow body) → read after commit.
	app.post("/write", async (c) =>
		c.json(
			await runEffect(
				c,
				Effect.gen(function* () {
					yield* sleep(80);
					steps.push("read");
					yield* transaction((session) =>
						Effect.gen(function* () {
							steps.push("tx");
							yield* fromPromise(() => probe().insertOne({ tag }, { session }));
							yield* sleep(150);
						})
					);
					steps.push("committed");
					yield* sleep(50);
					steps.push("after");
					return { ok: true };
				})
			)
		)
	);
	app.onError(onError);
	return app;
}

describe("client disconnect", () => {
	test("before the first transaction: interrupted, nothing written, 408 CLIENT_CLOSED_REQUEST", async () => {
		const steps: string[] = [];
		const app = interruptApp(steps, "early");
		const abort = new AbortController();
		setTimeout(() => abort.abort(), 20);
		const res = await app.request(
			new Request("http://test/write", { method: "POST", signal: abort.signal })
		);
		expect(res.status).toBe(408);
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			CLIENT_CLOSED_REQUEST
		);
		expect(steps).not.toContain("read");
		expect(await count("early")).toBe(0);
	});

	test("during the transaction: the transaction commits and the request runs to completion", async () => {
		const steps: string[] = [];
		const app = interruptApp(steps, "late");
		const abort = new AbortController();
		setTimeout(() => abort.abort(), 130);
		const res = await app.request(
			new Request("http://test/write", { method: "POST", signal: abort.signal })
		);
		expect(res.status).toBe(200);
		expect(steps).toEqual(["read", "tx", "committed", "after"]);
		expect(await count("late")).toBe(1);
	});
});

/* ------------------------------- transactions ----------------------------- */

describe("Database.transaction", () => {
	test("a TransientTransactionError defect keeps its label: withTransaction retries the body", async () => {
		let attempts = 0;
		const result = await runTest(
			transaction((session) =>
				Effect.gen(function* () {
					attempts += 1;
					yield* fromPromise(() =>
						probe().insertOne({ attempt: attempts, tag: "retry" }, { session })
					);
					if (attempts === 1) {
						return yield* Effect.die(
							Object.assign(new Error("WriteConflict"), {
								errorLabels: ["TransientTransactionError"],
							})
						);
					}
					return attempts;
				})
			)
		);
		expect(result).toBe(2);
		// The first attempt was aborted, only the second committed.
		expect(await probe().find({ tag: "retry" }).toArray()).toMatchObject([
			{ attempt: 2 },
		]);
	});

	test("a typed failure aborts the transaction and comes back typed (same instance)", async () => {
		const failure = new HttpError(409, "NOPE", "nope");
		const exit = await runTestExit(
			transaction((session) =>
				Effect.gen(function* () {
					yield* fromPromise(() =>
						probe().insertOne({ tag: "typed" }, { session })
					);
					return yield* Effect.fail(failure);
				})
			)
		);
		expect(Exit.isFailure(exit)).toBe(true);
		if (Exit.isFailure(exit)) {
			expect(Cause.squash(exit.cause)).toBe(failure);
		}
		expect(await count("typed")).toBe(0);
	});

	test("the idempotency commit hook of the caller's async context runs inside the transaction", async () => {
		const seen: string[] = [];
		await runWithCommitHook(
			{
				afterCommit: () => seen.push("afterCommit"),
				beforeCommit: async (session) => {
					seen.push(`beforeCommit:${session.inTransaction()}`);
					await probe().insertOne({ tag: "hook" }, { session });
				},
			},
			() =>
				runPromise(
					transaction((session) =>
						fromPromise(() => probe().insertOne({ tag: "hook" }, { session }))
					)
				)
		);
		expect(seen).toEqual(["beforeCommit:true", "afterCommit"]);
		expect(await count("hook")).toBe(2);
	});

	test("nested transactions with the caller's session run inline (one commit)", async () => {
		const seen: string[] = [];
		await runWithCommitHook(
			{
				beforeCommit: () => {
					seen.push("commit");
					return Promise.resolve();
				},
			},
			() =>
				runPromise(
					transaction((session) =>
						transaction(
							(inner) =>
								fromPromise(() =>
									probe().insertOne(
										{ same: inner === session, tag: "nested" },
										{
											session: inner,
										}
									)
								),
							{ session }
						)
					)
				)
		);
		expect(seen).toEqual(["commit"]);
		expect(await probe().findOne({ tag: "nested" })).toMatchObject({
			same: true,
		});
	});

	test("interrupting the fiber during a transaction waits for the commit", async () => {
		const fiber = appRuntime().runFork(
			transaction((session) =>
				Effect.gen(function* () {
					yield* fromPromise(() =>
						probe().insertOne({ tag: "uninterruptible" }, { session })
					);
					yield* sleep(100);
				})
			)
		);
		await new Promise((resolve) => setTimeout(resolve, 30));
		// Returns once the transaction has committed and the fiber has ended.
		await Effect.runPromise(Fiber.interrupt(fiber));
		const exit = await Effect.runPromise(Fiber.await(fiber));
		expect(Exit.hasInterrupts(exit)).toBe(true);
		expect(await count("uninterruptible")).toBe(1);
	});
});

/* ------------------------- wrappers, clock, runtime ----------------------- */

describe("promise wrapper and test helpers", () => {
	test("runPromise rejects with the original failure and defect instances", async () => {
		const failure = new HttpError(404, "GONE", "gone");
		const defect = new Error("defect");
		await expect(runPromise(Effect.fail(failure))).rejects.toBe(failure);
		await expect(runPromise(Effect.die(defect))).rejects.toBe(defect);
	});

	test("testLayer({ now }) freezes the clock", async () => {
		const at = new Date("2026-01-02T03:04:05.000Z");
		expect(await runTest(now, testLayer({ now: at }))).toEqual(at);
	});

	test("recordingLog captures RequestLog events", async () => {
		const { events, log } = recordingLog();
		const { RequestLog } = await import("./services");
		await runTest(
			Effect.flatMap(RequestLog, (l) => l.event("warn", { action: "probe" })),
			testLayer({ log })
		);
		expect(events).toEqual([
			{ error: undefined, fields: { action: "probe" }, level: "warn" },
		]);
	});

	test("disposeAppRuntime ends the runtime; the next use builds a new one", async () => {
		const first = appRuntime();
		await disposeAppRuntime();
		const second = appRuntime();
		expect(second).not.toBe(first);
		expect(await runPromise(Effect.succeed(1))).toBe(1);
	});

	test("shutdown disposes the runtime after the drain and before the database disconnect", async () => {
		const steps: string[] = [];
		const shutdown = createShutdown({
			disconnect: () => {
				steps.push("disconnect");
				return Promise.resolve();
			},
			disposeRuntime: async () => {
				await disposeAppRuntime();
				steps.push("disposeRuntime");
			},
			exit: () => steps.push("exit"),
			server: {
				stop: () => {
					steps.push("server.stop");
					return Promise.resolve();
				},
			},
			stopJobs: () => Promise.resolve(),
		});
		await shutdown("SIGTERM");
		resetHealth();
		expect(steps).toEqual([
			"server.stop",
			"disposeRuntime",
			"disconnect",
			"exit",
		]);
	});
});
