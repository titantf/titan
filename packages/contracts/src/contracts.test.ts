import { describe, expect, test } from "bun:test";

import { parseProxyHops, resolveClientIp } from "./client-ip";
import { DomainError, errorBody } from "./errors";
import { isIdempotencyKey, isMutation, newIdempotencyKey } from "./idempotency";

describe("contracts", () => {
	test("newIdempotencyKey returns unique v4 UUIDs", () => {
		const a = newIdempotencyKey();
		const b = newIdempotencyKey();
		expect(isIdempotencyKey(a)).toBe(true);
		expect(a).not.toBe(b);
	});

	test("fallback generator produces valid UUIDs", () => {
		const original = globalThis.crypto.randomUUID;
		try {
			Object.defineProperty(globalThis.crypto, "randomUUID", {
				configurable: true,
				value: undefined,
			});
			expect(isIdempotencyKey(newIdempotencyKey())).toBe(true);
		} finally {
			Object.defineProperty(globalThis.crypto, "randomUUID", {
				configurable: true,
				value: original,
			});
		}
	});

	test("isMutation", () => {
		expect(isMutation("post")).toBe(true);
		expect(isMutation("GET")).toBe(false);
	});

	test("DomainError carries status, code, details", () => {
		const err = new DomainError(409, "TAKEN", "Taken", { id: 1 });
		expect(err).toBeInstanceOf(Error);
		expect(err.status).toBe(409);
		expect(err.code).toBe("TAKEN");
		expect(errorBody(err.code, err.message, err.details)).toEqual({
			error: { code: "TAKEN", details: { id: 1 }, message: "Taken" },
		});
	});
});

describe("resolveClientIp", () => {
	const headers = (h: Record<string, string>) => new Headers(h);

	test("ignores the client-controlled leftmost X-Forwarded-For entry", () => {
		const h = headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.7" });
		expect(resolveClientIp(h, "10.0.0.1", { hops: 1 })).toBe("203.0.113.7");
		expect(resolveClientIp(h, "10.0.0.1", { hops: 2 })).toBe("6.6.6.6");
	});

	test("hops=0 uses the socket address", () => {
		const h = headers({ "x-forwarded-for": "6.6.6.6" });
		expect(resolveClientIp(h, "10.0.0.1", { hops: 0 })).toBe("10.0.0.1");
	});

	test("a configured edge header wins and junk is rejected", () => {
		const h = headers({
			"cf-connecting-ip": "198.51.100.4",
			"x-forwarded-for": "6.6.6.6",
		});
		expect(resolveClientIp(h, null, { header: "CF-Connecting-IP" })).toBe(
			"198.51.100.4"
		);
		const junk = headers({ "x-forwarded-for": "<script>" });
		expect(resolveClientIp(junk, "::1", { hops: 1 })).toBe("::1");
		expect(parseProxyHops("2")).toBe(2);
		expect(parseProxyHops("nope")).toBe(1);
	});
});
