/// <reference types="bun" />
// Hits that did not get through are sent once more, and count once.
import { afterEach, expect, test } from "bun:test";

import { sendHits } from "./use-mine";

const realFetch = globalThis.fetch;
const now = { sleep: () => Promise.resolve() };

afterEach(() => {
	globalThis.fetch = realFetch;
});

/** Answers from the second try on; the keys that were sent. */
function serve(): string[] {
	const keys: string[] = [];
	globalThis.fetch = ((_url: string, init?: RequestInit) => {
		keys.push(new Headers(init?.headers).get("Idempotency-Key") ?? "");
		return keys.length > 1
			? Promise.resolve(Response.json({ state: {} }))
			: Promise.reject(new TypeError("Failed to fetch"));
	}) as unknown as typeof fetch;
	return keys;
}

test("a lost bundle of hits goes out again with the same key", async () => {
	const keys = serve();
	await sendHits(12, false, now);
	expect(keys).toHaveLength(2);
	expect(keys[0]).not.toBe("");
	expect(keys[1]).toBe(keys[0] as string);
});

test("a page that is left sends them once", async () => {
	const keys = serve();
	await expect(sendHits(12, true, now)).rejects.toThrow();
	expect(keys).toHaveLength(1);
});
