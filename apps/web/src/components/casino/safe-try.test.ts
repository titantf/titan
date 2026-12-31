/// <reference types="bun" />
// A try whose answer got lost is sent again with the same key, so the player
// learns how it went; a refusal ends it at once.
import { afterEach, expect, test } from "bun:test";

import { createAttemptKeys } from "@/lib/attempt-keys";
import { sendTry } from "./safe-try";

const TRIED = { code: 420, safeId: "safe-1" };
const OPENED = { result: "unlocked", safeNumber: 7 };
const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

/** Answers each try with the next of `answers`; the keys that were sent. */
function serve(answers: (() => Promise<Response>)[]): string[] {
	const keys: string[] = [];
	globalThis.fetch = ((_url: string, init?: RequestInit) => {
		keys.push(new Headers(init?.headers).get("Idempotency-Key") ?? "");
		const answer = answers[keys.length - 1];
		return answer ? answer() : Promise.reject(new Error("one try too many"));
	}) as unknown as typeof fetch;
	return keys;
}

const lost = () => Promise.reject(new TypeError("Failed to fetch"));
const opened = () => Promise.resolve(Response.json(OPENED));
const now = { sleep: () => Promise.resolve() };

test("a lost answer still ends in the result of the try", async () => {
	const keys = serve([lost, opened]);
	const result = await sendTry(createAttemptKeys(), TRIED, now);
	expect(result).toMatchObject(OPENED);
	expect(keys).toHaveLength(2);
	expect(keys[0]).not.toBe("");
	expect(keys[1]).toBe(keys[0] as string);
});

test("the same code pressed again after no answer at all keeps its key", async () => {
	const keys = serve([lost, lost, lost, opened]);
	const kept = createAttemptKeys();
	await expect(sendTry(kept, TRIED, now)).rejects.toThrow();
	expect(await sendTry(kept, TRIED, now)).toMatchObject(OPENED);
	expect(keys).toHaveLength(4);
	expect(new Set(keys).size).toBe(1);
});

test("a refusal is not sent again", async () => {
	const keys = serve([
		() =>
			Promise.resolve(
				Response.json(
					{ error: { code: "NOT_ENOUGH_COINS", message: "Not enough" } },
					{ status: 400 }
				)
			),
	]);
	await expect(sendTry(createAttemptKeys(), TRIED, now)).rejects.toMatchObject({
		status: 400,
	});
	expect(keys).toHaveLength(1);
});
