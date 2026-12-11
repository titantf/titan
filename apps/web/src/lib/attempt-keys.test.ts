/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { cartAttempt } from "@/components/commerce/hooks";
import type { Cart } from "@/components/commerce/types";

import { ApiError } from "./api-client";
import { createAttemptKeys } from "./attempt-keys";

let n = 0;
const keys = () =>
	createAttemptKeys(() => {
		n += 1;
		return `key-${n}`;
	});

const cart = (lines: [string, number][]): Cart =>
	({
		count: lines.length,
		lines: lines.map(([id, quantity]) => ({
			item: { id },
			lineTotal: 500 * quantity,
			quantity,
			unitPrice: 500,
		})),
		total: 0,
	}) as unknown as Cart;

describe("attempt keys", () => {
	test("the same scope and payload reuse the key until retired", () => {
		const a = keys();
		const first = a.keyFor("buy:1", { itemId: "1" });
		expect(a.keyFor("buy:1", { itemId: "1" })).toBe(first);
		expect(a.keyFor("buy:2", { itemId: "2" })).not.toBe(first);
		a.done("buy:1");
		expect(a.keyFor("buy:1", { itemId: "1" })).not.toBe(first);
	});

	test("cart checkout: a changed cart is a new attempt (never replays the old purchase)", () => {
		// frontend-cart-checkout-replays-stale-attempt: the body is only
		// { recipientId }, so the key must follow the cart lines.
		const a = keys();
		const before = a.keyFor("cart", cartAttempt(null, cart([["hat", 1]])));
		// Lost ack: retrying the same cart reuses the key (server replays).
		expect(a.keyFor("cart", cartAttempt(null, cart([["hat", 1]])))).toBe(
			before
		);
		// The user adds the item again: a different purchase, a fresh key.
		expect(a.keyFor("cart", cartAttempt(null, cart([["hat", 2]])))).not.toBe(
			before
		);
		expect(
			a.keyFor("cart", cartAttempt("friend", cart([["hat", 2]])))
		).not.toBe(before);
	});

	test("settle retires the key only on final answers", () => {
		// frontend-attempt-key-not-retired-after-terminal-409
		const a = keys();
		const first = a.keyFor("buy:1");
		expect(
			a.settle("buy:1", new ApiError(503, "OUTCOME_UNKNOWN", "unknown"))
		).toBe(false);
		expect(a.settle("buy:1", new TypeError("Failed to fetch"))).toBe(false);
		expect(a.keyFor("buy:1")).toBe(first);
		expect(
			a.settle(
				"buy:1",
				new ApiError(409, "IDEMPOTENT_REPLAY_UNAVAILABLE", "reload")
			)
		).toBe(true);
		expect(a.keyFor("buy:1")).not.toBe(first);
	});
});
