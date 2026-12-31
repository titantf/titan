// The answer to a press gets lost and the player presses again: the second
// request carries the first one's Idempotency-Key, so the API replays the
// result and does not buy, post or vote a second time.
import { afterEach, expect, test } from "bun:test";
import { IDEMPOTENCY_HEADER } from "@hype/contracts/idempotency";

import { api, newAttemptKey, newIdempotencyKey } from "@/lib/api-client";
import { createAttemptKeys, sendAttempt } from "@/lib/attempt-keys";

const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

/** Answers the next requests: "lost" never answers. Says the keys sent. */
function network(...answers: ("lost" | "ok")[]): (string | null)[] {
	const keys: (string | null)[] = [];
	globalThis.fetch = ((_url: string, init?: RequestInit) => {
		keys.push(new Headers(init?.headers).get(IDEMPOTENCY_HEADER));
		return answers.shift() === "lost"
			? Promise.reject(new TypeError("Failed to fetch"))
			: Promise.resolve(Response.json({ ok: true }));
	}) as unknown as typeof fetch;
	return keys;
}

const failed = (request: Promise<unknown>) =>
	request.then(
		() => false,
		() => true
	);

test("the second press after a lost answer is the same attempt", async () => {
	const keys = network("lost", "ok", "ok");
	const send = () => api.post("/api/support/tickets", { subject: "Trade" });
	expect(await failed(send())).toBe(true);
	await send();
	await send();
	expect(keys[0]).toBeTruthy();
	expect(keys[1]).toBe(keys[0] as string);
	// Answered: one more is a new ticket.
	expect(keys[2]).not.toBe(keys[0]);
});

test("a change that says the state it wants gets a new key", async () => {
	const keys = network("lost", "ok");
	const send = () => api.put("/api/forum/likes/1", { liked: true });
	expect(await failed(send())).toBe(true);
	await send();
	expect(keys[0]).toBeTruthy();
	expect(keys[1]).toBeTruthy();
	expect(keys[1]).not.toBe(keys[0]);
});

test("a purchase from a window opened again is the same purchase", async () => {
	const keys = network("lost", "ok", "ok");
	/** Every window has its own attempts, as `useAttemptKeys` makes them. */
	const buyInNewWindow = () => {
		const body = { amount: 1, itemId: "hat" };
		return sendAttempt(createAttemptKeys(newAttemptKey), body, (init) =>
			api.post("/api/commerce/shop/buy", body, init)
		);
	};
	expect(await failed(buyInNewWindow())).toBe(true);
	await buyInNewWindow();
	await buyInNewWindow();
	expect(keys[0]).toBeTruthy();
	expect(keys[1]).toBe(keys[0] as string);
	// Paid and answered: one more is a new purchase.
	expect(keys[2]).not.toBe(keys[0]);
});

test("a caller's own key, or none, stays as it is", async () => {
	const keys = network("lost", "ok", "lost", "ok");
	const own = newIdempotencyKey();
	const post = (idempotencyKey: string | false) =>
		api.post("/api/shop/buy", { id: 1 }, { idempotencyKey });
	expect(await failed(post(own))).toBe(true);
	await post(own);
	expect(await failed(post(false))).toBe(true);
	await post(false);
	expect(keys).toEqual([own, own, null, null]);
});
