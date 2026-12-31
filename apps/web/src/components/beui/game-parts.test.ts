/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { floor2, formatMultiplier, formatShort, heat } from "./game-parts";

describe("multipliers of the casino games", () => {
	test("two decimals, short when large, never rounded up", () => {
		expect(formatMultiplier(2.5)).toBe("2.50x");
		expect(formatMultiplier(12_590)).toBe("12.5Kx");
		expect(formatMultiplier(1e100)).toBe("1e100x");
		expect(floor2(2.3)).toBe(2.3);
		expect(floor2(1.999)).toBe(1.99);
	});

	test("labels drop the zeros", () => {
		expect(formatShort(2)).toBe("2x");
		expect(formatShort(1.5)).toBe("1.5x");
		expect(formatShort(1200)).toBe("1.2Kx");
	});

	test("the heat goes up at 2x and 10x", () => {
		expect([1.99, 2, 9.99, 10].map(heat)).toEqual([
			"cool",
			"warm",
			"warm",
			"hot",
		]);
	});
});
