import { describe, expect, test } from "bun:test";

import {
	createTestClient,
	errorCode,
	idempotencyKeyFor,
	requestHeaders,
} from "./test-client";

const fresh = () => "fresh-key";

describe("idempotencyKeyFor", () => {
	test("a mutation sends the given key or a fresh one", () => {
		expect(idempotencyKeyFor("POST", undefined, fresh)).toBe("fresh-key");
		expect(idempotencyKeyFor("DELETE", "mine", fresh)).toBe("mine");
	});

	test("a GET, a null key or an empty key sends none", () => {
		expect(idempotencyKeyFor("GET", undefined, fresh)).toBeUndefined();
		expect(idempotencyKeyFor("GET", "mine", fresh)).toBeUndefined();
		expect(idempotencyKeyFor("POST", null, fresh)).toBeUndefined();
		expect(idempotencyKeyFor("POST", "", fresh)).toBeUndefined();
	});
});

describe("requestHeaders", () => {
	test("origin, cookie and JSON type", () => {
		expect(
			requestHeaders("http://site", "GET", {
				body: {},
				user: { cookie: "c=1" },
			})
		).toEqual({
			"content-type": "application/json",
			cookie: "c=1",
			origin: "http://site",
		});
		expect(requestHeaders("http://site", "GET")).toEqual({
			origin: "http://site",
		});
	});

	test("an idempotency-key header wins over the generated one", () => {
		expect(
			requestHeaders("http://site", "POST", {
				headers: { "idempotency-key": "header-key" },
				key: "ignored",
			})["idempotency-key"]
		).toBe("header-key");
		expect(
			requestHeaders("http://site", "POST")["idempotency-key"]
		).toBeString();
	});
});

describe("createTestClient", () => {
	test("prefixes the path and sends the JSON body", async () => {
		const seen: { init: RequestInit; path: string }[] = [];
		const call = createTestClient(
			{
				request: (path, init) => {
					seen.push({ init, path });
					return new Response(JSON.stringify({ error: { code: "NOPE" } }), {
						status: 409,
					});
				},
			},
			{ origin: "http://site", prefix: "/api/x" }
		);
		const res = await call("PUT", "/y", { body: { a: 1 }, key: "k" });
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("NOPE");
		expect(seen).toEqual([
			{
				init: {
					body: '{"a":1}',
					headers: {
						"content-type": "application/json",
						"idempotency-key": "k",
						origin: "http://site",
					},
					method: "PUT",
				},
				path: "/api/x/y",
			},
		]);
	});
});
