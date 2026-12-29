/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { wholeAmount } from "./whole-amount";

describe("wholeAmount", () => {
	test("decimals never make the amount bigger", () => {
		expect(wholeAmount("1.50")).toBe("1.");
		expect(Number(wholeAmount("1.50"))).toBe(1);
		expect(wholeAmount("1.5.0")).toBe("1.");
		expect(wholeAmount(".")).toBe(".");
	});

	test("it keeps the digits, up to the most allowed", () => {
		expect(wholeAmount("1,234")).toBe("1234");
		expect(wholeAmount(" 12a ")).toBe("12");
		expect(wholeAmount("123456", 4)).toBe("1234");
		expect(wholeAmount("")).toBe("");
	});
});
