// Payload measures (./event-payload.ts): the idempotency hash, the byte size
// the limit counts and the payload copy a terminal row may keep.
import { describe, expect, test } from "bun:test";

import { LIMITS } from "@hype/game-contract";

import { payloadBytes, payloadHash, terminalPayload } from "./event-payload";

const SHA256_HEX = /^[0-9a-f]{64}$/u;

const env = {
	occurredAt: 1_700_000_000,
	payload: { a: 1, b: { c: [1, 2] } },
	prevSeq: 4,
	sessionId: "s1",
	steamId: "76561198000000001",
	type: "match.kill",
	v: 1,
};

describe("payloadHash", () => {
	test("is a sha256 hex digest independent of key order", () => {
		const hash = payloadHash(env);
		expect(hash).toMatch(SHA256_HEX);
		expect(payloadHash({ ...env, payload: { b: { c: [1, 2] }, a: 1 } })).toBe(
			hash
		);
	});

	test("treats undefined keys as absent and missing fields as null", () => {
		expect(
			payloadHash({ ...env, payload: { ...env.payload, gone: undefined } })
		).toBe(payloadHash(env));
		expect(payloadHash({ ...env, prevSeq: undefined })).toBe(
			payloadHash({ ...env, prevSeq: null })
		);
	});

	test("changes with any hashed field", () => {
		const hash = payloadHash(env);
		expect(payloadHash({ ...env, seqIgnored: 1 } as typeof env)).toBe(hash);
		expect(payloadHash({ ...env, v: 2 })).not.toBe(hash);
		expect(payloadHash({ ...env, payload: { a: 2 } })).not.toBe(hash);
		expect(payloadHash({ ...env, sessionId: "s2" })).not.toBe(hash);
	});
});

describe("payloadBytes", () => {
	test("counts the UTF-8 bytes of the JSON (null when absent)", () => {
		expect(payloadBytes(undefined)).toBe(4);
		expect(payloadBytes({ a: "é" })).toBe(Buffer.byteLength('{"a":"é"}'));
	});
});

describe("terminalPayload", () => {
	test("keeps a storable object within the size limit", () => {
		expect(terminalPayload({ a: 1 })).toEqual({ a: 1 });
	});

	test("drops non-objects and oversized payloads", () => {
		expect(terminalPayload(null)).toBeUndefined();
		expect(terminalPayload("x")).toBeUndefined();
		expect(
			terminalPayload({ big: "x".repeat(LIMITS.maxPayloadBytes) })
		).toBeUndefined();
	});

	test("drops a payload Mongo can not store", () => {
		expect(terminalPayload({ $set: 1 })).toBeUndefined();
	});
});
