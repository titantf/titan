// onError + evlog: expected 4xx are recorded at warn without the error object
// (evlog's Hono middleware logs `c.error` at error level with a stack).
import { describe, expect, test } from "bun:test";
import { CommitOutcomeUnknownError } from "@hype/db/lib/tx";
import { Hono } from "hono";
import type { AppEnv } from "./http";
import {
	isDatabaseUnavailable,
	onError,
	tooManyRequests,
	unauthorized,
} from "./http";

function buildApp() {
	const calls: { kind: string; message: string; ctx?: unknown }[] = [];
	const seenErrors: (Error | undefined)[] = [];
	const app = new Hono<AppEnv>();
	app.use(async (c, next) => {
		const log = {
			error: (e: Error) => calls.push({ kind: "error", message: e.message }),
			warn: (message: string, ctx?: unknown) =>
				calls.push({ ctx, kind: "warn", message }),
		};
		c.set("log", log as unknown as AppEnv["Variables"]["log"]);
		await next();
		// What evlog's middleware inspects after the handler chain.
		seenErrors.push(c.error);
	});
	app.get("/401", () => {
		throw unauthorized();
	});
	app.get("/429", () => {
		throw tooManyRequests();
	});
	app.get("/500", () => {
		throw new Error("boom");
	});
	app.get("/conflict", () => {
		// What withTransaction rethrows once its retries are exhausted.
		throw Object.assign(new Error("WriteConflict error"), {
			code: 112,
			codeName: "WriteConflict",
			errorLabels: ["TransientTransactionError"],
		});
	});
	app.get("/unknown-commit", () => {
		throw new CommitOutcomeUnknownError(
			Object.assign(new Error("ack lost"), {
				errorLabels: ["UnknownTransactionCommitResult"],
			})
		);
	});
	app.get("/network", () => {
		throw Object.assign(new Error("connection 47 to 127.0.0.1 closed"), {
			name: "MongoNetworkError",
		});
	});
	app.onError(onError);
	return { app, calls, seenErrors };
}

describe("onError logging", () => {
	test("401/429 are warn-level, with no error left for evlog", async () => {
		const { app, calls, seenErrors } = buildApp();
		expect((await app.request("/401")).status).toBe(401);
		expect((await app.request("/429")).status).toBe(429);
		expect(seenErrors).toEqual([undefined, undefined]);
		expect(calls.map((c) => c.kind)).toEqual(["warn", "warn"]);
		expect(calls[0]?.ctx).toEqual({
			error: {
				code: "UNAUTHORIZED",
				message: "Sign in required",
				name: "HttpError",
				status: 401,
			},
		});
	});

	test("unexpected errors still log at error level", async () => {
		const { app, calls, seenErrors } = buildApp();
		expect((await app.request("/500")).status).toBe(500);
		expect(calls.map((c) => c.kind)).toEqual(["error"]);
		expect(seenErrors[0]).toBeInstanceOf(Error);
	});

	test("an exhausted write conflict is a retryable 503, not a 500", async () => {
		const { app, calls, seenErrors } = buildApp();
		const res = await app.request("/conflict");
		expect(res.status).toBe(503);
		expect(res.headers.get("Retry-After")).toBe("1");
		expect(await res.json()).toEqual({
			error: {
				code: "TRANSACTION_CONFLICT",
				message:
					"Too many concurrent updates; nothing was changed. Please try again.",
			},
		});
		expect(calls.map((c) => c.kind)).toEqual(["warn"]);
		expect(seenErrors).toEqual([undefined]);
	});
});

describe("onError transient database errors (chaos-01 / chaos-05)", () => {
	test("a commit whose outcome is unknown → 503 OUTCOME_UNKNOWN + Retry-After, warn", async () => {
		const { app, calls, seenErrors } = buildApp();
		const res = await app.request("/unknown-commit");
		expect(res.status).toBe(503);
		expect(res.headers.get("Retry-After")).toBe("2");
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			"OUTCOME_UNKNOWN"
		);
		expect(calls.map((c) => c.kind)).toEqual(["warn"]);
		expect(seenErrors).toEqual([undefined]);
	});

	test("a dropped connection → 503 DATABASE_UNAVAILABLE + Retry-After, warn", async () => {
		const { app, calls, seenErrors } = buildApp();
		const res = await app.request("/network");
		expect(res.status).toBe(503);
		expect(res.headers.get("Retry-After")).toBe("1");
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			"DATABASE_UNAVAILABLE"
		);
		expect(calls.map((c) => c.kind)).toEqual(["warn"]);
		expect(seenErrors).toEqual([undefined]);
	});

	test("classifies driver errors by name, code, label and cause", () => {
		const coded = (code: number) => Object.assign(new Error("x"), { code });
		for (const name of [
			"MongoNetworkError",
			"MongoNetworkTimeoutError",
			"MongoPoolClearedError",
			"MongoServerSelectionError",
			"MongooseServerSelectionError",
		]) {
			expect(
				isDatabaseUnavailable(Object.assign(new Error(name), { name }))
			).toBe(true);
		}
		for (const code of [91, 189, 10_107, 11_600, 11_602, 13_435, 13_436]) {
			expect(isDatabaseUnavailable(coded(code))).toBe(true);
		}
		expect(
			isDatabaseUnavailable(
				Object.assign(new Error("x"), { errorLabels: ["RetryableWriteError"] })
			)
		).toBe(true);
		expect(
			isDatabaseUnavailable(new Error("wrapped", { cause: coded(91) }))
		).toBe(true);
		expect(isDatabaseUnavailable(coded(11_000))).toBe(false);
		expect(isDatabaseUnavailable(new Error("boom"))).toBe(false);
	});
});
