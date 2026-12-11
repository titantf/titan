/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { realms } from "./realms";

/*
 * Holds src/app/realms.css (the realm palette, also when the Designer replaces
 * it) to the docs contrast rule: each realm colour is text and a filled
 * button colour on the page background, so it needs 4.5:1 (WCAG AA) against
 * white in light mode and against pure black in dark mode.
 */

const css = readFileSync(
	join(import.meta.dir, "..", "app", "realms.css"),
	"utf8"
).replace(/\/\*[\s\S]*?\*\//gu, "");

function readBlock(selector: ":root" | ".dark"): Map<string, string> {
	const values = new Map<string, string>();
	const blockPattern = /(?<selectors>[^{}]+)\{(?<body>[^{}]*)\}/gu;
	for (const [, selectors = "", body = ""] of css.matchAll(blockPattern)) {
		if (!selectors.split(",").some((s) => s.trim() === selector)) {
			continue;
		}
		for (const [, name = "", value = ""] of body.matchAll(
			/--(?<name>[a-z0-9-]+)-color\s*:\s*(?<value>[^;]+);/gu
		)) {
			values.set(name, value.trim());
		}
	}
	return values;
}

function channel(hex: string): number {
	const c = Number.parseInt(hex, 16) / 255;
	return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

const hexColour = /^#(?<hex>[0-9a-f]{3}|[0-9a-f]{6})$/iu;

/** WCAG 2 relative luminance of a #rgb or #rrggbb colour. */
function luminance(color: string): number {
	const match = hexColour.exec(color);
	if (!match?.[1]) {
		throw new Error(`${color} is not a #rgb or #rrggbb hex colour`);
	}
	const digits =
		match[1].length === 3 ? [...match[1]].map((d) => d + d).join("") : match[1];
	const [r, g, b] = [0, 2, 4].map((i) => channel(digits.slice(i, i + 2)));
	return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrast(a: string, b: string): number {
	const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

const light = readBlock(":root");
const dark = readBlock(".dark");

describe("contrast", () => {
	test("matches the WCAG reference values", () => {
		expect(contrast("#ffffff", "#000000")).toBeCloseTo(21, 5);
		expect(contrast("#777", "#fff")).toBeCloseTo(4.48, 2);
	});
});

describe("realm palette (src/app/realms.css)", () => {
	for (const { slug } of realms) {
		test(`${slug} has a light value with 4.5:1 on white`, () => {
			const value = light.get(slug);
			expect(value).toBeDefined();
			expect(contrast(value ?? "", "#ffffff")).toBeGreaterThanOrEqual(4.5);
		});

		test(`${slug} has a dark value with 4.5:1 on black`, () => {
			const value = dark.get(slug);
			expect(value).toBeDefined();
			expect(contrast(value ?? "", "#000000")).toBeGreaterThanOrEqual(4.5);
		});
	}
});
