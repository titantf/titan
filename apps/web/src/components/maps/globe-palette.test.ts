import { describe, expect, test } from "bun:test";

import { shade } from "./globe-palette";

describe("shade", () => {
	test("no players is empty land", () => {
		expect(shade(0, 10)).toBe(0);
		expect(shade(5, 0)).toBe(0);
		expect(shade(Number.NaN, 10)).toBe(0);
	});

	test("the busiest country is full colour, one player still shows", () => {
		expect(shade(10, 10)).toBe(1);
		expect(shade(1, 10_000)).toBeGreaterThan(0.12);
		expect(shade(1, 10_000)).toBeLessThan(0.2);
	});

	test("square-root scale", () => {
		expect(shade(25, 100)).toBeCloseTo(0.12 + 0.88 * 0.5);
	});
});
