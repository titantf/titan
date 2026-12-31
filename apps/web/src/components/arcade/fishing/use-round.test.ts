/// <reference types="bun" />
// A fight the player won is sent again while the server restarts or is busy,
// always with the same key; a real refusal ends it at once.
import { afterEach, expect, test } from "bun:test";

import { sendCast, sendFight, sendStrike } from "./use-round";

const FIGHT = { line: "line-1", toggles: [120, 480] };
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

const refused = (status: number, code: string) => () =>
	Promise.resolve(
		Response.json({ error: { code, message: code } }, { status })
	);
const now = { sleep: () => Promise.resolve() };

test("a restart and a lost connection do not lose the catch", async () => {
	const keys = serve([
		refused(503, "UNAVAILABLE"),
		() => Promise.reject(new TypeError("Failed to fetch")),
		() => Promise.resolve(Response.json({ end: "landed" })),
	]);
	expect(await sendFight(FIGHT, now)).toMatchObject({ end: "landed" });
	expect(keys).toHaveLength(3);
	expect(keys[0]).not.toBe("");
	expect(new Set(keys).size).toBe(1);
});

test("a refusal is not sent again", async () => {
	const keys = serve([refused(409, "FISHING_NO_LINE")]);
	await expect(sendFight(FIGHT, now)).rejects.toMatchObject({ status: 409 });
	expect(keys).toHaveLength(1);
});

test("a strike whose answer got lost still starts the fight", async () => {
	const keys = serve([
		() => Promise.reject(new TypeError("Failed to fetch")),
		() => Promise.resolve(Response.json({ reel: null, result: "hooked" })),
	]);
	expect(await sendStrike("line-1", now)).toMatchObject({ result: "hooked" });
	expect(keys).toHaveLength(2);
	expect(keys[0]).not.toBe("");
	expect(keys[1]).toBe(keys[0] as string);
});

test("a cast whose answer got lost goes on with the line that is out", async () => {
	const keys = serve([
		() => Promise.reject(new TypeError("Failed to fetch")),
		() => Promise.resolve(Response.json({ calm: false, line: "line-1" })),
	]);
	expect(await sendCast({ calm: false, cut: false }, now)).toMatchObject({
		line: "line-1",
	});
	expect(keys).toHaveLength(2);
	expect(keys[0]).not.toBe("");
	expect(keys[1]).toBe(keys[0] as string);
});
