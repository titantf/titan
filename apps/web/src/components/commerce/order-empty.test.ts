/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { emptyWords } from "./order-empty";

describe("an empty tab on the orders page", () => {
	test("Pending never says that orders were delivered (#4324)", () => {
		const words = emptyWords("pending", { pending: 0, trading: false });
		expect(words.title).toBe("Nothing pending");
		const shown = `${words.title} ${words.text}`.toLowerCase();
		expect(shown).not.toContain("deliver");
	});

	test("an open Steam trade is named, and History has its own words", () => {
		expect(emptyWords("pending", { pending: 1, trading: true }).title).toBe(
			"No other orders"
		);
		expect(emptyWords("history", { pending: 0, trading: false }).title).toBe(
			"No history"
		);
	});

	test("an empty History names an order that is still open", () => {
		const words = emptyWords("history", { pending: 1, trading: false });
		expect(words.title).toBe("No finished orders");
		expect(words.text).toContain("Pending");
	});
});
