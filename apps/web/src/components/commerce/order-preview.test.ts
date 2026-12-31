/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { cardRefundNote, previewReady } from "./order-preview";

const data = { orderIds: ["a"] };

describe("confirming an order action (#4258)", () => {
	test("waits until the affected orders are loaded", () => {
		const first = { data: undefined, failed: false, loading: true };
		expect(previewReady(first)).toBe(false);
		expect(previewReady({ data, failed: false, loading: true })).toBe(false);
		expect(previewReady({ data, failed: false, loading: false })).toBe(true);
	});

	test("stays closed when loading failed or no order is left", () => {
		expect(previewReady({ data, failed: true, loading: false })).toBe(false);
		const none = { orderIds: [] };
		expect(previewReady({ data: none, failed: false, loading: false })).toBe(
			false
		);
	});
});

describe("refunding a card-paid order (#5951)", () => {
	test("says that the card is not paid back", () => {
		expect(cardRefundNote(["Buy Keys"])).toContain(
			"does not pay the card back"
		);
		expect(cardRefundNote(["Withdraw Gems", "Buy Refined"])).toContain("Polar");
	});

	test("says nothing for orders in gems", () => {
		expect(cardRefundNote(["Withdraw Gems"])).toBeNull();
		expect(cardRefundNote([])).toBeNull();
	});
});
