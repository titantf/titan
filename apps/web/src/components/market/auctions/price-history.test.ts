/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { formatPercent, percentChange, trendOf } from "./price-history";

describe("price change", () => {
	test("percent from one price to another, none from zero", () => {
		expect(percentChange(1000, 1100)).toBeCloseTo(10);
		expect(percentChange(1000, 900)).toBeCloseTo(-10);
		expect(percentChange(0, 900)).toBeNull();
	});

	test("one decimal under 10, none above, a real minus sign", () => {
		expect(formatPercent(4.24)).toBe("+4.2%");
		expect(formatPercent(-12.4)).toBe("−12%");
		expect(formatPercent(0.01)).toBe("0%");
	});

	test("trend", () => {
		expect(trendOf(null)).toBe("flat");
		expect(trendOf(0.01)).toBe("flat");
		expect(trendOf(3)).toBe("up");
		expect(trendOf(-3)).toBe("down");
	});
});
