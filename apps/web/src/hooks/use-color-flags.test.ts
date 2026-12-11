import { describe, expect, test } from "bun:test";

import { hasChroma } from "./use-color-flags";

const px = (...rgba: number[][]) => Uint8ClampedArray.from(rgba.flat());

describe("colour flag detection", () => {
	test("a red pixel is colour (the Swiss flag drew)", () => {
		expect(hasChroma(px([255, 255, 255, 255], [218, 41, 28, 255]))).toBe(true);
	});

	test("grey letters and blank canvas are not (no flag glyphs)", () => {
		expect(hasChroma(px([0, 0, 0, 255], [120, 120, 124, 200]))).toBe(false);
		expect(hasChroma(px([0, 0, 0, 0], [0, 0, 0, 0]))).toBe(false);
	});

	test("transparent pixels do not count, whatever their colour", () => {
		expect(hasChroma(px([255, 0, 0, 0]))).toBe(false);
	});
});
