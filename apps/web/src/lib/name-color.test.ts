/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	contrastRatio,
	MIN_CONTRAST,
	nameColorStyle,
	normalizeHex,
	readableColor,
	readablePair,
} from "./name-color";

const WHITE = "#ffffff";
const LIGHT_MUTED = "#f5f5f5";
const BLACK = "#000000";
const DARK_HOVER = "#1f1f1f";
const LIGHT_DARK_RE = /^light-dark\(#[0-9a-f]{6}, #22c55e\)$/u;

describe("normalizeHex", () => {
	test("accepts legacy values without '#', short and alpha forms", () => {
		expect(normalizeHex("22C55E")).toBe("#22c55e");
		expect(normalizeHex("#22c55e")).toBe("#22c55e");
		expect(normalizeHex("2c5")).toBe("#22cc55");
		expect(normalizeHex("22c55eff")).toBe("#22c55e");
		expect(normalizeHex(" 22C55E ")).toBe("#22c55e");
	});

	test("rejects anything that is not a hex colour", () => {
		for (const bad of [
			"",
			null,
			undefined,
			"red",
			"url(x)",
			"#12",
			"zzzzzz",
			"1;color:red",
		]) {
			expect(normalizeHex(bad)).toBeNull();
		}
	});
});

describe("readablePair", () => {
	// The seed's Titan+ colour, the legacy rarity grey and a navy that
	// vanishes on black; plus extremes.
	const samples = [
		"22C55E",
		"b0c3d9",
		"000080",
		"ffffff",
		"000000",
		"ffff00",
		"4b69ff",
		"eb4b4b",
	];

	for (const raw of samples) {
		test(`${raw} reaches AA on every surface of both themes`, () => {
			const pair = readablePair(raw);
			expect(pair).not.toBeNull();
			if (!pair) {
				return;
			}
			expect(contrastRatio(pair.light, WHITE)).toBeGreaterThanOrEqual(
				MIN_CONTRAST
			);
			expect(contrastRatio(pair.light, LIGHT_MUTED)).toBeGreaterThanOrEqual(
				MIN_CONTRAST
			);
			expect(contrastRatio(pair.dark, BLACK)).toBeGreaterThanOrEqual(
				MIN_CONTRAST
			);
			expect(contrastRatio(pair.dark, DARK_HOVER)).toBeGreaterThanOrEqual(
				MIN_CONTRAST
			);
		});
	}

	test("colours that already pass are left untouched", () => {
		expect(readablePair("#b91c1c")?.light).toBe("#b91c1c");
		expect(readablePair("#22c55e")?.dark).toBe("#22c55e");
	});

	test("the seed's #22C55E was failing and is now darkened in light mode", () => {
		expect(contrastRatio("#22c55e", WHITE)).toBeLessThan(MIN_CONTRAST);
		expect(readablePair("22C55E")?.light).not.toBe("#22c55e");
	});
});

describe("readableColor / nameColorStyle", () => {
	test("emit light-dark() so the colour follows the theme", () => {
		expect(readableColor("22C55E")).toMatch(LIGHT_DARK_RE);
		expect(nameColorStyle("22C55E")?.color).toBe(readableColor("22C55E"));
	});

	test("invalid input inherits the normal text colour", () => {
		expect(readableColor("javascript:alert(1)")).toBeUndefined();
		expect(nameColorStyle("")).toBeUndefined();
		expect(nameColorStyle(undefined)).toBeUndefined();
	});
});
