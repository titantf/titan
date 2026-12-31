import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	ApiError,
	attemptFinished,
	clientErrorFields,
	createReportGate,
	errorMessage,
	fetchWithTimeout,
	isUnauthorized,
	MAX_RETRY_AFTER_MS,
	nextPageParam,
	outcomeUncertain,
	parseApiResponse,
	parseRetryAfter,
	RequestTimeoutError,
} from "./http-client";

const json = (status: number, body?: unknown, headers = {}) =>
	new Response(body === undefined ? null : JSON.stringify(body), {
		headers: { "content-type": "application/json", ...headers },
		status,
	});

describe("one ApiError for every client", () => {
	test("web, native and the extension re-export this class", () => {
		for (const file of [
			"../../../packages/site/src/lib/api-client.ts",
			"../../../apps/native/lib/request.ts",
			"../../../apps/extension/lib/request.ts",
		]) {
			const source = readFileSync(new URL(file, import.meta.url), "utf8");
			expect(source).not.toContain("class ApiError");
			expect(source).toContain("@hype/contracts/http-client");
		}
	});

	test("the module stays zod-free (only dependency-free siblings)", () => {
		const source = readFileSync(
			new URL("http-client.ts", import.meta.url),
			"utf8"
		);
		const specs = [
			...source.matchAll(/^(?:import|export)\s[^;]*?from\s+"([^"]+)";/gm),
		].map((m) => m[1]);
		expect(specs.sort()).toEqual(["./errors", "./request-id"]);
	});
});

describe("parseApiResponse", () => {
	test("JSON, text and empty bodies", async () => {
		expect(await parseApiResponse(json(200, { ok: 1 }))).toEqual({ ok: 1 });
		expect(await parseApiResponse(new Response("hi"))).toBe("hi");
		expect(
			await parseApiResponse(new Response(null, { status: 204 }))
		).toBeUndefined();
	});

	test("a web page with status 200 is an error, and its outcome is unknown", async () => {
		const error = await parseApiResponse(
			new Response("<!doctype html><title>Sign in to the Wi-Fi</title>", {
				headers: { "content-type": "text/html; charset=utf-8" },
			})
		).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({ code: "HTTP_WEB_PAGE", status: 502 });
		expect(outcomeUncertain(error)).toBe(true);
		expect(attemptFinished(error)).toBe(false);
	});

	test("the API's error body becomes an ApiError with every field", async () => {
		const error = await parseApiResponse(
			json(
				503,
				{
					error: {
						code: "OUTCOME_UNKNOWN",
						details: { a: 1 },
						message: "Could not confirm",
						requestId: "req-12345678",
					},
				},
				{ "retry-after": "2" }
			)
		).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({
			code: "OUTCOME_UNKNOWN",
			details: { a: 1 },
			message: "Could not confirm",
			requestId: "req-12345678",
			retryAfterMs: 2000,
			status: 503,
		});
	});

	test("a proxy's plain-text error is HTTP_<status> with the header id", async () => {
		const error = await parseApiResponse(
			new Response("Internal Server Error", {
				headers: { "x-request-id": "hdr-12345678" },
				status: 500,
				statusText: "Internal Server Error",
			})
		).catch((e: unknown) => e);
		expect(error).toMatchObject({
			code: "HTTP_500",
			message: "Internal Server Error",
			requestId: "hdr-12345678",
			status: 500,
		});
		const bare = await parseApiResponse(
			new Response("", { status: 502 })
		).catch((e: unknown) => e);
		expect(bare).toMatchObject({
			code: "HTTP_502",
			message: "Request failed (502)",
		});
	});
});

describe("an answer that stops halfway (#5789)", () => {
	const part = (text: string) => new TextEncoder().encode(text);
	const typed = { headers: { "content-type": "application/json" } };

	test("ends in RequestTimeoutError and gives the connection up", async () => {
		let cancelled = false;
		const res = new Response(
			new ReadableStream<Uint8Array>({
				cancel: () => {
					cancelled = true;
				},
				start: (stream) => stream.enqueue(part('{"items":[1,')),
			}),
			typed
		);
		const error = await parseApiResponse(res, 30).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(RequestTimeoutError);
		expect(outcomeUncertain(error)).toBe(true);
		expect(attemptFinished(error)).toBe(false);
		expect(cancelled).toBe(true);
	});

	test("a slow one that keeps moving arrives, longer than the limit in all", async () => {
		const bytes = part(JSON.stringify({ name: "Zoë ★ 中文", ok: true }));
		let at = 0;
		const res = new Response(
			new ReadableStream<Uint8Array>({
				pull: async (stream) => {
					await new Promise((resolve) => setTimeout(resolve, 15));
					// One byte at a time also cuts the letters of more than one byte.
					stream.enqueue(bytes.slice(at, at + 1));
					at += 1;
					if (at === bytes.length) {
						stream.close();
					}
				},
			}),
			typed
		);
		const started = performance.now();
		expect(await parseApiResponse(res, 300)).toEqual({
			name: "Zoë ★ 中文",
			ok: true,
		});
		expect(performance.now() - started).toBeGreaterThan(300);
	});

	test("without parts (React Native) the whole answer has one limit", async () => {
		const res = {
			headers: new Headers(),
			ok: true,
			status: 200,
			text: () => new Promise<string>(() => undefined),
		} as unknown as Response;
		const error = await parseApiResponse(res, 5000, 20).catch(
			(e: unknown) => e
		);
		expect(error).toBeInstanceOf(RequestTimeoutError);
		expect((error as RequestTimeoutError).timeoutMs).toBe(20);
	});
});

describe("parseRetryAfter", () => {
	test("seconds, HTTP dates, garbage and the cap", () => {
		expect(parseRetryAfter("2")).toBe(2000);
		expect(parseRetryAfter(null)).toBeUndefined();
		expect(parseRetryAfter("soon")).toBeUndefined();
		const now = Date.parse("2026-01-01T00:00:00Z");
		expect(parseRetryAfter("Thu, 01 Jan 2026 00:00:05 GMT", now)).toBe(5000);
		expect(parseRetryAfter("Thu, 01 Jan 2025 00:00:05 GMT", now)).toBe(0);
		expect(parseRetryAfter("999999")).toBe(MAX_RETRY_AFTER_MS);
	});
});

describe("error classification", () => {
	const api = (status: number, code: string) => new ApiError(status, code, "m");

	test("outcomeUncertain: network, timeouts, unknown-outcome codes, proxy 5xx", () => {
		expect(outcomeUncertain(new TypeError("Failed to fetch"))).toBe(true);
		expect(outcomeUncertain(new RequestTimeoutError(10))).toBe(true);
		expect(outcomeUncertain(api(503, "OUTCOME_UNKNOWN"))).toBe(true);
		expect(outcomeUncertain(api(409, "IN_PROGRESS"))).toBe(true);
		expect(outcomeUncertain(api(409, "IDEMPOTENT_REPLAY_UNAVAILABLE"))).toBe(
			true
		);
		expect(outcomeUncertain(api(500, "HTTP_500"))).toBe(true);
		// The API's own answers say what happened.
		expect(outcomeUncertain(api(503, "TRANSACTION_CONFLICT"))).toBe(false);
		expect(outcomeUncertain(api(402, "INSUFFICIENT_FUNDS"))).toBe(false);
		expect(outcomeUncertain(api(401, "UNAUTHORIZED"))).toBe(false);
	});

	test("attemptFinished: terminal 4xx retire the key, retryable answers keep it", () => {
		expect(attemptFinished(api(409, "IDEMPOTENT_REPLAY_UNAVAILABLE"))).toBe(
			true
		);
		expect(attemptFinished(api(409, "IDEMPOTENCY_KEY_REUSED"))).toBe(true);
		expect(attemptFinished(api(402, "INSUFFICIENT_FUNDS"))).toBe(true);
		expect(attemptFinished(api(409, "IN_PROGRESS"))).toBe(false);
		expect(attemptFinished(api(429, "RATE_LIMITED"))).toBe(false);
		expect(attemptFinished(api(503, "OUTCOME_UNKNOWN"))).toBe(false);
		expect(attemptFinished(new TypeError("offline"))).toBe(false);
	});

	test("isUnauthorized and errorMessage", () => {
		expect(isUnauthorized(api(401, "UNAUTHORIZED"))).toBe(true);
		expect(isUnauthorized(api(403, "FORBIDDEN"))).toBe(false);
		expect(errorMessage(api(400, "X"))).toBe("m");
		expect(errorMessage("nope", "fallback")).toBe("fallback");
	});
});

describe("fetchWithTimeout", () => {
	const hang = (_: string, init: RequestInit) =>
		new Promise<Response>((_resolve, reject) => {
			init.signal?.addEventListener("abort", () =>
				reject(new DOMException("aborted", "AbortError"))
			);
		});

	test("a request with no answer ends in RequestTimeoutError", async () => {
		const error = await fetchWithTimeout(hang, "/x", {}, 20).catch(
			(e: unknown) => e
		);
		expect(error).toBeInstanceOf(RequestTimeoutError);
		expect(outcomeUncertain(error)).toBe(true);
	});

	test("the caller's own abort is passed through unchanged", async () => {
		const controller = new AbortController();
		const pending = fetchWithTimeout(
			hang,
			"/x",
			{ signal: controller.signal },
			5000
		).catch((e: unknown) => e);
		controller.abort();
		const error = await pending;
		expect(error).not.toBeInstanceOf(RequestTimeoutError);
		expect((error as Error).name).toBe("AbortError");
	});

	test("an answer in time is returned", async () => {
		const res = await fetchWithTimeout(
			() => Promise.resolve(new Response("ok")),
			"/x",
			{},
			1000
		);
		expect(await res.text()).toBe("ok");
	});
});

describe("shared helpers", () => {
	test("nextPageParam: cursor and legacy pages", () => {
		expect(nextPageParam({ nextCursor: "abc" })).toEqual({ cursor: "abc" });
		expect(nextPageParam({ nextCursor: null })).toBeNull();
		expect(nextPageParam({ hasMore: true, page: 2 })).toEqual({ page: 3 });
		expect(nextPageParam({ hasMore: false, page: 2 })).toBeNull();
	});

	test("crash report fields are truncated to the intake's limits", () => {
		const error = Object.assign(new Error("x".repeat(900)), {
			requestId: "r".repeat(90),
		});
		const fields = clientErrorFields(error, `/a?${"q".repeat(10)}`);
		expect(fields.message).toHaveLength(500);
		expect(fields.requestId).toHaveLength(64);
		expect(fields.route).toBe("/a");
	});

	test("the report gate sends each error once, at most max", () => {
		const gate = createReportGate(2);
		const a = new Error("a");
		expect(gate(a)).toBe(true);
		expect(gate(a)).toBe(false);
		expect(gate(new Error("b"))).toBe(true);
		expect(gate(new Error("c"))).toBe(false);
	});
});
