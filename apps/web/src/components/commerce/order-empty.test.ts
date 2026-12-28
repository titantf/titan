/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { emptyWords } from "./order-empty";

describe("an empty tab on the orders page", () => {
	test("Pending never says that orders were delivered (#4324)", () => {
		const words = emptyWords("pending", false);
		expect(words.title).toBe("Nothing pending");
		const shown = `${words.title} ${words.text}`.toLowerCase();
		expect(shown).not.toContain("deliver");
	});

	test("an open Steam trade is named, and History has its own words", () => {
		expect(emptyWords("pending", true).title).toBe("No other orders");
		expect(emptyWords("history", false).title).toBe("No history");
	});
});
