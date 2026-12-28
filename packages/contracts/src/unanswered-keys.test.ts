import { describe, expect, test } from "bun:test";

import { ApiError } from "./http-client";
import { isIdempotencyKey } from "./idempotency";
import { mutationFlightKey } from "./single-flight";
import { apiArea, createUnansweredKeys } from "./unanswered-keys";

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

test("the area of a path", () => {
	expect(apiArea("/api/party/3/join?from=chat")).toBe("/api/party");
	expect(apiArea("/api/party")).toBe("/api/party");
	expect(apiArea("/api/core/bans/appeal/replies")).toBe("/api/core/bans");
	expect(apiArea("/api/core/presence")).toBe("/api/core/presence");
});
