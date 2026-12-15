import { describe, expect, test } from "bun:test";

import {
	hsvToRgb,
	parseColor,
	parseHex,
	rgbToHsv,
	sameColor,
	toHexString,
} from "./color";

describe("parseHex", () => {
	test("reads 3, 6 and 8 digits, with or without #", () => {
		expect(parseHex("#fff")).toEqual({ a: 1, b: 255, g: 255, r: 255 });
		expect(parseHex("E7B53B")).toEqual({ a: 1, b: 59, g: 181, r: 231 });
		expect(parseHex("#00000080")?.a).toBeCloseTo(128 / 255);
	});

	test("refuses anything else", () => {
		expect(parseHex("")).toBeNull();
		expect(parseHex(undefined)).toBeNull();
		expect(parseHex("#12345")).toBeNull();
		expect(parseHex("red")).toBeNull();
	});
});

describe("parseColor", () => {
	test("reads hex and CSS rgb()", () => {
		expect(parseColor("#ffffff")).toEqual({ a: 1, b: 255, g: 255, r: 255 });
		expect(parseColor("rgb(235, 226, 202)")).toEqual({
			a: 1,
			b: 202,
			g: 226,
			r: 235,
		});
		expect(parseColor("rgba(0, 0, 0, 0.5)")?.a).toBe(0.5);
		expect(parseColor("rgb(10 20 30 / 50%)")?.a).toBe(0.5);
		expect(parseColor("transparent")).toBeNull();
	});
});

describe("toHexString", () => {
	test("writes lowercase #rrggbb", () => {
		expect(toHexString({ a: 1, b: 59, g: 181, r: 231 })).toBe("#e7b53b");
	});

	test("adds alpha only when asked and see-through", () => {
		const clear = { a: 0.5, b: 0, g: 0, r: 0 };
		expect(toHexString(clear)).toBe("#000000");
		expect(toHexString(clear, true)).toBe("#00000080");
		expect(toHexString({ ...clear, a: 1 }, true)).toBe("#000000");
	});
});

describe("HSV", () => {
	test("round trips every hex the picker stores", () => {
		for (const hex of ["#ffffff", "#000000", "#b8383b", "#5885a2", "#4bdeff"]) {
			const rgb = parseHex(hex);
			if (!rgb) {
				throw new Error(hex);
			}
			expect(sameColor(hsvToRgb(rgbToHsv(rgb)), rgb)).toBe(true);
		}
	});

	test("knows the primaries", () => {
		expect(rgbToHsv({ a: 1, b: 0, g: 0, r: 255 })).toEqual({
			a: 1,
			h: 0,
			s: 100,
			v: 100,
		});
		expect(hsvToRgb({ a: 1, h: 120, s: 100, v: 100 })).toEqual({
			a: 1,
			b: 0,
			g: 255,
			r: 0,
		});
		expect(rgbToHsv({ a: 1, b: 255, g: 0, r: 0 }).h).toBe(240);
	});
});
