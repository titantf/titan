import { describe, expect, test } from "bun:test";

import { ApiError } from "./http-client";
import { isIdempotencyKey } from "./idempotency";
import { mutationFlightKey } from "./single-flight";
import {
	apiArea,
	createUnansweredKeys,
	type KeyStorage,
	type UnansweredKeys,
} from "./unanswered-keys";

const LOST = new TypeError("Failed to fetch");
const REFUSED = new ApiError(409, "NOT_ENOUGH", "You need 5 more gems");
const BUSY = new ApiError(409, "IN_PROGRESS", "Still working on it");
const DOWN = new ApiError(503, "UNAVAILABLE", "Try again");

/** A client that says which key each attempt was sent with. */
function client(now?: () => number) {
	const keys = createUnansweredKeys(now);
	const press = async (
		path: string,
		fails?: Error,
		{ body, method = "POST" }: { body?: unknown; method?: string } = {}
	): Promise<string | undefined> => {
		let sent: string | undefined;
		await keys
			.run(
				{ flight: mutationFlightKey(method, path, body), method, path },
				(key) => {
					sent = key;
					return fails ? Promise.reject(fails) : Promise.resolve("ok");
				}
			)
			.catch((error: unknown) => {
				expect(error).toBe(fails);
			});
		return sent;
	};
	return { keys, press };
}

describe("a press after a lost answer", () => {
	test("goes out with the same key until an answer comes", async () => {
		const { keys, press } = client();
		const first = await press("/api/support/tickets", LOST);
		expect(isIdempotencyKey(first)).toBe(true);
		expect(await press("/api/support/tickets", DOWN)).toBe(first);
		expect(await press("/api/support/tickets", BUSY)).toBe(first);
		expect(await press("/api/support/tickets")).toBe(first);
		expect(keys.size()).toBe(0);
		// The next one is a new ticket.
		expect(await press("/api/support/tickets")).not.toBe(first);
	});

	test("a refusal ends the attempt", async () => {
		const { press } = client();
		const first = await press("/api/lottery/buy", LOST);
		expect(await press("/api/lottery/buy", REFUSED)).toBe(first);
		expect(await press("/api/lottery/buy")).not.toBe(first);
	});

	test("another body or path is another attempt", async () => {
		const { press } = client();
		const first = await press("/api/items/use", LOST, { body: { id: 1 } });
		expect(await press("/api/items/use", LOST, { body: { id: 2 } })).not.toBe(
			first
		);
		expect(await press("/api/items/use", LOST, { body: { id: 1 } })).toBe(
			first
		);
	});

	test("join, leave and join again is a new join", async () => {
		const { press } = client();
		const join = await press("/api/party/3/join", LOST);
		await press("/api/core/presence");
		await press("/api/party/3/leave", REFUSED);
		expect(await press("/api/party/3/join", LOST)).toBe(join);
		await press("/api/party/3/leave");
		expect(await press("/api/party/3/join")).not.toBe(join);
	});

	test("is forgotten after ten minutes", async () => {
		let time = 0;
		const { press } = client(() => time);
		const first = await press("/api/shop/claim", LOST);
		time += 9 * 60_000;
		expect(await press("/api/shop/claim", LOST)).toBe(first);
		time += 10 * 60_000;
		expect(await press("/api/shop/claim")).not.toBe(first);
	});
});

test("a PUT and a request with a key of its own get no key here", async () => {
	const { keys, press } = client();
	expect(await press("/api/likes/1", LOST, { method: "PUT" })).toBeUndefined();
	expect(
		await press("/api/upload", LOST, { body: new FormData() })
	).toBeUndefined();
	expect(keys.size()).toBe(0);
});

describe("a component's key", () => {
	const PATH = "/api/commerce/shop/buy";
	const NEVER = new Promise<never>(() => undefined);
	const hat = { amount: 1, itemId: "hat" };
	const buy = (
		keys: UnansweredKeys,
		answer: Promise<unknown>,
		{ body = hat, context = "hat", key = keys.attemptKey(context) } = {}
	) => {
		let sent: string | undefined;
		const done = keys
			.run(
				{
					flight: mutationFlightKey("POST", PATH, body),
					key,
					method: "POST",
					path: PATH,
				},
				(as) => {
					sent = as;
					return answer;
				}
			)
			.catch(() => undefined);
		return { done, key, sent: () => sent };
	};
	const lost = () => Promise.reject(LOST);
	/** One tab: `open()` is the page after another reload. */
	const tab = () => {
		const kept = new Map<string, string>();
		const storage: KeyStorage = {
			getItem: (name) => kept.get(name) ?? null,
			setItem: (name, value) => {
				kept.set(name, value);
			},
		};
		return { kept, open: () => createUnansweredKeys(Date.now, storage) };
	};

	test("a window opened again pays with the key of the lost answer", async () => {
		const keys = createUnansweredKeys();
		const first = buy(keys, lost());
		await first.done;
		expect(first.sent()).toBe(first.key);
		const again = buy(keys, lost());
		await again.done;
		expect(again.sent()).toBe(first.key);
		// The same window once more, and the answer comes.
		const third = buy(keys, Promise.resolve("ok"), { key: again.key });
		await third.done;
		expect(third.sent()).toBe(first.key);
		// Paid: one more is a new purchase.
		const next = buy(keys, Promise.resolve("ok"));
		await next.done;
		expect(next.sent()).toBe(next.key);
	});

	test("lasts over a reload, also one before the answer", async () => {
		const { kept, open } = tab();
		const first = buy(open(), NEVER);
		const second = buy(open(), lost());
		await second.done;
		expect(second.sent()).toBe(first.key);
		const third = buy(open(), Promise.resolve("ok"));
		await third.done;
		expect(third.sent()).toBe(first.key);
		expect([...kept.values()].join()).not.toContain("hat");
		const next = buy(open(), Promise.resolve("ok"));
		await next.done;
		expect(next.sent()).toBe(next.key);
	});

	test("another purchase with the same body keeps its own key", async () => {
		const keys = createUnansweredKeys();
		await buy(keys, lost()).done;
		const other = buy(keys, lost(), { context: "another cart" });
		await other.done;
		expect(other.sent()).toBe(other.key);
	});

	test("a second window during a slow purchase does not buy twice", async () => {
		const keys = createUnansweredKeys();
		const slow = Promise.withResolvers<unknown>();
		const first = buy(keys, slow.promise);
		// The API answers the same key with "not finished yet".
		const busy = new ApiError(409, "IN_PROGRESS", "Still being processed");
		const second = buy(keys, Promise.reject(busy));
		await second.done;
		expect(second.sent()).toBe(first.key);
		slow.resolve("ok");
		await first.done;
		expect(keys.size()).toBe(0);
		// Bought: the second window's next press is a new purchase.
		const next = buy(keys, lost(), { key: second.key });
		await next.done;
		expect(next.sent()).toBe(second.key);
		// Its answer got lost: a third window tries that one again.
		const again = buy(keys, Promise.resolve("ok"));
		await again.done;
		expect(again.sent()).toBe(second.key);
	});

	test("a refused purchase is over in every window", async () => {
		const keys = createUnansweredKeys();
		await buy(keys, lost()).done;
		const again = buy(keys, Promise.reject(REFUSED));
		await again.done;
		const next = buy(keys, Promise.resolve("ok"));
		await next.done;
		expect(next.sent()).toBe(next.key);
	});

	test("a view count or a preview does not make it forget", async () => {
		const keys = createUnansweredKeys();
		const first = buy(keys, lost());
		await first.done;
		const quietly = (path: string, key?: false) =>
			keys.run({ flight: null, key, method: "POST", path }, () =>
				Promise.resolve("ok")
			);
		await quietly("/api/commerce/views", false);
		await quietly("/api/commerce/preview");
		const again = buy(keys, Promise.resolve("ok"));
		await again.done;
		expect(again.sent()).toBe(first.key);
	});

	test("broken or blocked storage does not stop a purchase", async () => {
		for (const raw of ["{", "null", '[["1",null],["2",{"key":"x"}]]']) {
			const keys = createUnansweredKeys(Date.now, {
				getItem: () => raw,
				setItem: () => {
					throw new Error("QuotaExceededError");
				},
			});
			expect(keys.size()).toBe(0);
			const first = buy(keys, Promise.resolve("ok"));
			// biome-ignore lint/performance/noAwaitInLoops: one page after the other
			await first.done;
			expect(first.sent()).toBe(first.key);
		}
	});
});

test("the area of a path", () => {
	expect(apiArea("/api/party/3/join?from=chat")).toBe("/api/party");
	expect(apiArea("/api/party")).toBe("/api/party");
	expect(apiArea("/api/core/bans/appeal/replies")).toBe("/api/core/bans");
	expect(apiArea("/api/core/presence")).toBe("/api/core/presence");
});
