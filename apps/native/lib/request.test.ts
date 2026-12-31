/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { CLIENT_HEADER } from "@hype/contracts/client";
import {
	IDEMPOTENCY_HEADER,
	isIdempotencyKey,
} from "@hype/contracts/idempotency";
import {
	isValidRequestId,
	REQUEST_ID_HEADER,
} from "@hype/contracts/request-id";

import {
	ApiError,
	buildInit,
	buildUrl,
	failureText,
	isNotFound,
	isUnauthorized,
	nextPageParam,
	parseResponse,
	requestTimeoutMs,
} from "./request";

const json = (status: number, body?: unknown) =>
	new Response(body === undefined ? "" : JSON.stringify(body), { status });

describe("isNotFound", () => {
	test("only the API's own answer counts, not a proxy's 404", () => {
		expect(isNotFound(new ApiError(404, "NOT_FOUND", "Item not found."))).toBe(
			true
		);
		expect(isNotFound(new ApiError(404, "HTTP_404", "Not Found"))).toBe(false);
		expect(isNotFound(new ApiError(500, "INTERNAL", "Oops"))).toBe(false);
		expect(isNotFound(null)).toBe(false);
	});
});

describe("failureText", () => {
	test("a failure on our side reads as a sentence", () => {
		for (const error of [
			new ApiError(500, "INTERNAL_ERROR", "Internal Server Error"),
			new ApiError(500, "HTTP_500", "Internal Server Error"),
			new ApiError(502, "HTTP_502", "Bad Gateway"),
		]) {
			expect(failureText(error)).toBe(
				"This is a problem on our side. Please try again in a moment."
			);
		}
	});

	test("words written for the player stay", () => {
		const text = "Your network answered with a web page.";
		expect(failureText(new ApiError(502, "HTTP_WEB_PAGE", text))).toBe(text);
		expect(
			failureText(new ApiError(403, "FORBIDDEN", "Only for the owner."))
		).toBe("Only for the owner.");
		expect(failureText(new Error("The request timed out"))).toBe(
			"The request timed out"
		);
	});
});

describe("buildUrl", () => {
	test("resolves the path and drops empty query values", () => {
		expect(
			buildUrl("https://api.test", "/api/forum/threads", {
				a: undefined,
				b: null,
				c: "",
				feed: "recent",
				limit: 20,
				unread: true,
			})
		).toBe(
			"https://api.test/api/forum/threads?feed=recent&limit=20&unread=true"
		);
	});
});

describe("buildInit", () => {
	test("GET carries no body, content-type or idempotency key", () => {
		const init = buildInit({}, { [CLIENT_HEADER]: "native/1.0.0" });
		expect(init.method).toBe("GET");
		expect(init.body).toBeUndefined();
		expect(init.headers[IDEMPOTENCY_HEADER]).toBeUndefined();
		expect(init.headers["content-type"]).toBeUndefined();
		expect(init.headers[CLIENT_HEADER]).toBe("native/1.0.0");
	});

	test("each mutation gets a fresh UUID Idempotency-Key", () => {
		const a = buildInit({ body: { all: true }, method: "POST" });
		const b = buildInit({ body: { all: true }, method: "POST" });
		const keyA = a.headers[IDEMPOTENCY_HEADER];
		expect(isIdempotencyKey(keyA)).toBe(true);
		expect(keyA).not.toBe(b.headers[IDEMPOTENCY_HEADER]);
		expect(a.headers["content-type"]).toBe("application/json");
		expect(a.body).toBe('{"all":true}');
	});

	test("every attempt gets its own X-Request-Id", () => {
		const a = buildInit({ idempotencyKey: "same", method: "POST" });
		const b = buildInit({ idempotencyKey: "same", method: "POST" });
		expect(isValidRequestId(a.headers[REQUEST_ID_HEADER])).toBe(true);
		expect(a.headers[REQUEST_ID_HEADER]).not.toBe(b.headers[REQUEST_ID_HEADER]);
	});

	test("a retry reuses the caller's key; false omits it", () => {
		const key = "8f14e45f-ceea-467a-9575-3b3a5c6b5d3e";
		for (const _attempt of [1, 2, 3]) {
			expect(
				buildInit({ idempotencyKey: key, method: "DELETE" }).headers[
					IDEMPOTENCY_HEADER
				]
			).toBe(key);
		}
		expect(
			buildInit({ idempotencyKey: false, method: "PUT" }).headers[
				IDEMPOTENCY_HEADER
			]
		).toBeUndefined();
	});
});

describe("parseResponse", () => {
	test("returns the JSON body on success (null for empty)", async () => {
		expect(await parseResponse(json(200, { ok: 1 }))).toEqual({ ok: 1 });
		expect(await parseResponse(json(204))).toBeNull();
	});

	test("throws ApiError with the server's code, message and details", async () => {
		const error = await parseResponse(
			json(409, {
				error: {
					code: "IDEMPOTENCY_KEY_REUSED",
					details: { key: "x" },
					message: "Key reused",
					requestId: "req-12345678",
				},
			})
		).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({
			code: "IDEMPOTENCY_KEY_REUSED",
			details: { key: "x" },
			message: "Key reused",
			requestId: "req-12345678",
			status: 409,
		});
	});

	test("non-JSON errors become HTTP_<status>; 401 is unauthorized", async () => {
		const error = await parseResponse(
			new Response("<html>bad gateway</html>", { status: 502 })
		).catch((e: unknown) => e);
		expect(error).toMatchObject({ code: "HTTP_502", status: 502 });
		expect(isUnauthorized(error)).toBe(false);
		expect(isUnauthorized(new ApiError(401, "UNAUTHORIZED", "x"))).toBe(true);
	});
});

describe("nextPageParam", () => {
	test("cursor pages", () => {
		expect(nextPageParam({ nextCursor: "abc" })).toEqual({ cursor: "abc" });
		expect(nextPageParam({ nextCursor: null })).toBeNull();
	});

	test("legacy page/hasMore pages", () => {
		expect(nextPageParam({ hasMore: true, page: 2 })).toEqual({ page: 3 });
		expect(nextPageParam({ hasMore: false, page: 2 })).toBeNull();
	});
});

describe("requestTimeoutMs", () => {
	test("every request has a client-side deadline (RN never times out on Android)", () => {
		expect(requestTimeoutMs("GET")).toBe(15_000);
		expect(requestTimeoutMs("POST")).toBe(20_000);
		expect(requestTimeoutMs()).toBe(15_000);
	});
});
