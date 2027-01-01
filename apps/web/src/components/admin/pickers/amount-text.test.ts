/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { amountBoxText } from "./amount-text";

const PRESETS = ["1", "5", "10", "25", "50"].map((value) => ({
	label: `$${value}`,
	value,
}));

/** Types each key after what the box shows, as staff do. */
function typeInBox(keys: string): string {
	let value = "";
	let typed = "";
	for (const key of keys) {
		typed = amountBoxText(value, typed, PRESETS) + key;
		value = typed;
	}
	return value;
}

describe("the amount box", () => {
	test("keeps an amount that starts like a preset", () => {
		expect(typeInBox("15")).toBe("15");
		expect(typeInBox("1000")).toBe("1000");
		expect(typeInBox("2.50")).toBe("2.50");
	});

	test("a picked preset stays on its chip", () => {
		expect(amountBoxText("10", "", PRESETS)).toBe("");
		expect(amountBoxText("10", "15", PRESETS)).toBe("");
	});

	test("shows an amount that is no preset", () => {
		expect(amountBoxText("7.50", "", PRESETS)).toBe("7.50");
	});
});
