import { describe, expect, test } from "bun:test";

import { lightsScale } from "./seasonal-separator";

describe("festive lights on narrow strings", () => {
	test("a desktop card keeps the full-size bulbs", () => {
		expect(lightsScale(1112)).toBe(1);
		expect(lightsScale(1000)).toBe(1);
	});

	test("a phone draws the same bulbs smaller, never dropping them", () => {
		expect(lightsScale(390)).toBe(0.72);
		expect(lightsScale(800)).toBeCloseTo(0.8);
	});
});
