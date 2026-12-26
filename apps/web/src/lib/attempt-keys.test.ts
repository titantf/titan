/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { cartAttempt } from "@/components/commerce/hooks";
import type { Cart } from "@/components/commerce/types";

import { ApiError } from "@/lib/api-client";
import { createAttemptKeys, sendAttempt } from "@/lib/attempt-keys";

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

describe("one press, one purchase", () => {
	const seeds = { cropId: "carrot", quantity: 5 };
	/** A shop that charges once per key; `lost` answers never arrive. */
	const shop = (lost: number) => {
		const paid = new Set<string>();
		let left = lost;
		const buy = ({ idempotencyKey }: { idempotencyKey: string }) => {
			paid.add(idempotencyKey);
			if (left > 0) {
				left -= 1;
				return Promise.reject(new TypeError("Failed to fetch"));
			}
			return Promise.resolve(idempotencyKey);
		};
		return { buy, paid };
	};

	test("pressing again after a lost answer does not pay twice", async () => {
		const a = keys();
		const { buy, paid } = shop(2);
		await expect(sendAttempt(a, seeds, buy)).rejects.toThrow();
		await expect(sendAttempt(a, seeds, buy)).rejects.toThrow();
		await sendAttempt(a, seeds, buy);
		expect(paid.size).toBe(1);
		// Answered: buying the same again is a new purchase.
		await sendAttempt(a, seeds, buy);
		expect(paid.size).toBe(2);
	});

	test("another choice, or a refusal, starts a new purchase", async () => {
		const a = keys();
		const { buy, paid } = shop(1);
		await expect(sendAttempt(a, seeds, buy)).rejects.toThrow();
		const other = await sendAttempt(a, { ...seeds, quantity: 1 }, buy);
		expect(paid.size).toBe(2);
		const refused: string[] = [];
		for (let i = 0; i < 2; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one press after the other
			await sendAttempt(a, seeds, ({ idempotencyKey }) => {
				refused.push(idempotencyKey);
				return Promise.reject(
					new ApiError(400, "INSUFFICIENT_FUNDS", "Not enough credits")
				);
			}).catch(() => undefined);
		}
		expect(new Set([other, ...refused]).size).toBe(3);
	});
});
