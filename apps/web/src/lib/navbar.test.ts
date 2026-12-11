/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	DEFAULT_LOOK,
	lookAttributes,
	parseLook,
	serializeLook,
} from "./accent";
import { contrastRatio, MIN_CONTRAST, mix, toHex, toRgb } from "./contrast";
import {
	DARK_NAV_SURFACE,
	LIGHT_NAV_SURFACE,
	NAVBAR_COLOURS,
	NAVBAR_SHADES,
	navbarFromAccount,
	navbarHex,
	navbarInk,
	navbarProperties,
	navbarToAccount,
	navbarTokens,
	navbarValue,
	parseNavbarValue,
} from "./navbar";

/** WCAG 1.4.11: icons need 3:1. */
const MIN_ICON_CONTRAST = 3;
const WHITE = "#ffffff";
const BLACK = "#000000";
const LIGHT_DARK_PAIR = /^light-dark\(#[0-9a-f]{6}, #[0-9a-f]{6}\)$/u;
/** The dim dark page (oklch 0.17 0.008 245). */
const DIM_PAGE = "#0d1013";

/** `color` drawn at `alpha` over `surface` (the rail's `text-foreground/85`). */
const over = (color: string, alpha: number, surface: string) =>
	toHex(mix(toRgb(surface), toRgb(color), alpha));

const EVERY_COLOUR = NAVBAR_COLOURS.flatMap((colour) =>
	NAVBAR_SHADES.map((shade) => ({
		hex: navbarHex(colour.id, shade),
		label: `${colour.id}-${shade}`,
	}))
);

describe("palette", () => {
	test("eleven colours in eight shades, the old site's values", () => {
		expect(EVERY_COLOUR).toHaveLength(88);
		expect(navbarHex("red", 300)).toBe("#ffa1a4");
		expect(navbarHex("blue", 600)).toBe("#3e8ef7");
		expect(navbarHex("yellow", 100)).toBe("#fff6b5");
		expect(navbarHex("brown", 800)).toBe("#6b534c");
		expect(NAVBAR_COLOURS.map((c) => c.id)).not.toContain("grey");
	});
});

describe("coloured nav contrast", () => {
	for (const { hex, label } of EVERY_COLOUR) {
		test(`${label}: words, quiet words, pill and icons pass`, () => {
			const t = navbarTokens(hex);
			expect(t.bg).toBe(hex);
			expect(contrastRatio(t.fg, t.bg)).toBeGreaterThanOrEqual(MIN_CONTRAST);
			expect(contrastRatio(t.fg, t.pill)).toBeGreaterThanOrEqual(MIN_CONTRAST);
			expect(contrastRatio(t.fgMuted, t.bg)).toBeGreaterThanOrEqual(
				MIN_CONTRAST
			);
			expect(contrastRatio(t.fgMuted, t.pill)).toBeGreaterThanOrEqual(
				MIN_CONTRAST
			);
			for (const surface of [t.bg, t.pill]) {
				expect(
					contrastRatio(over(t.fg, 0.85, surface), surface)
				).toBeGreaterThanOrEqual(MIN_ICON_CONTRAST);
			}
			// The pill is a visible step off the fill.
			expect(t.pill).not.toBe(t.bg);
		});
	}

	test("light colours get dark words, deep ones white", () => {
		expect(navbarTokens(navbarHex("yellow", 200)).fg).not.toBe(WHITE);
		expect(navbarTokens(navbarHex("indigo", 800)).fg).toBe(WHITE);
	});
});

describe("inverse nav ink", () => {
	for (const { hex, label } of EVERY_COLOUR) {
		test(`${label}: readable on both themes' surfaces`, () => {
			const ink = navbarInk(hex);
			for (const surface of [toHex(LIGHT_NAV_SURFACE), WHITE]) {
				expect(contrastRatio(ink.light, surface)).toBeGreaterThanOrEqual(
					MIN_CONTRAST
				);
			}
			for (const surface of [toHex(DARK_NAV_SURFACE), DIM_PAGE, BLACK]) {
				expect(contrastRatio(ink.dark, surface)).toBeGreaterThanOrEqual(
					MIN_CONTRAST
				);
			}
		});
	}

	test("a colour that already reads is kept as it is", () => {
		expect(navbarInk("#364ff5").light).toBe("#364ff5");
	});
});

describe("account fields", () => {
	test("grey, the old Black (Default), and unknown names are the default nav", () => {
		for (const navbar of ["grey", "", "magenta"]) {
			expect(
				navbarFromAccount({ intensity: 600, inverseNavbar: false, navbar })
			).toBeNull();
		}
		expect(
			navbarFromAccount({ intensity: 300, inverseNavbar: true, navbar: "grey" })
		).toBeNull();
	});

	test("a colour keeps its shade and inverse; a bad shade is 600", () => {
		expect(
			navbarFromAccount({ intensity: 200, inverseNavbar: true, navbar: "teal" })
		).toEqual({ colour: "teal", inverse: true, shade: 200 });
		expect(
			navbarFromAccount({ intensity: 650, inverseNavbar: false, navbar: "red" })
		).toEqual({ colour: "red", inverse: false, shade: 600 });
	});

	test("the default saves as the old site's grey 600, not inverse", () => {
		expect(navbarToAccount(null)).toEqual({
			intensity: 600,
			inverseNavbar: false,
			navbar: "grey",
		});
		const choice = { colour: "pink", inverse: true, shade: 100 } as const;
		expect(navbarFromAccount(navbarToAccount(choice))).toEqual(choice);
	});
});

describe("look cookie and <html>", () => {
	test("the choice round-trips through the cookie", () => {
		const look = {
			...DEFAULT_LOOK,
			navbar: { colour: "green", inverse: true, shade: 700 },
		} as const;
		expect(parseLook(serializeLook(look))).toEqual(look);
		expect(parseNavbarValue(navbarValue(look.navbar), false)).toEqual({
			...look.navbar,
			inverse: false,
		});
	});

	test("the default look writes nothing for the nav", () => {
		expect(serializeLook(DEFAULT_LOOK)).not.toContain("nav");
		const attributes = lookAttributes(DEFAULT_LOOK);
		expect(attributes["data-navbar"]).toBeUndefined();
		expect(attributes["data-navbar-inverse"]).toBeUndefined();
		expect(navbarProperties(null)).toEqual({});
		expect(parseLook("accent=red&nav=grey-600").navbar).toBeNull();
		expect(parseNavbarValue("nonsense", true)).toBeNull();
	});

	test("coloured and inverse looks set their attributes and properties", () => {
		const coloured = { colour: "blue", inverse: false, shade: 600 } as const;
		expect(lookAttributes({ ...DEFAULT_LOOK, navbar: coloured })).toMatchObject(
			{ "data-navbar": "blue-600", "data-navbar-inverse": undefined }
		);
		expect(Object.keys(navbarProperties(coloured)).sort()).toEqual([
			"--navbar-bg",
			"--navbar-fg",
			"--navbar-fg-muted",
			"--navbar-pill",
		]);
		const inverse = { ...coloured, inverse: true };
		expect(
			lookAttributes({ ...DEFAULT_LOOK, navbar: inverse })[
				"data-navbar-inverse"
			]
		).toBe("");
		expect(navbarProperties(inverse)["--navbar-ink"]).toMatch(LIGHT_DARK_PAIR);
	});
});
