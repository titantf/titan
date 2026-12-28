/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { createAttemptKeys } from "@/lib/attempt-keys";

import {
	purchaseDone,
	purchaseFailed,
	purchaseKey,
	type SentPurchase,
} from "./sent-purchase";

const hat: SentPurchase = {
	amount: 1,
	currency: "credits",
	item: undefined,
	itemId: "hat",
};
const scarf: SentPurchase = { ...hat, itemId: "scarf" };

describe("a purchase in a shop window", () => {
	test("done after its window moved on: the next one is a new purchase", () => {
		const attempts = createAttemptKeys();
		const first = purchaseKey(attempts, hat);
		const other = purchaseKey(attempts, scarf);
		purchaseDone(attempts, hat);
		expect(purchaseKey(attempts, hat)).not.toBe(first);
		expect(purchaseKey(attempts, scarf)).toBe(other);
	});

	test("a lost answer keeps the key, so nothing is paid twice", () => {
		const attempts = createAttemptKeys();
		const first = purchaseKey(attempts, hat);
		expect(purchaseFailed(attempts, hat, new TypeError("lost"))).toBe(false);
		expect(purchaseKey(attempts, hat)).toBe(first);
	});
});
