/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = join(import.meta.dirname, "..");
const read = (path: string): string => readFileSync(join(src, path), "utf8");

const a11y = read("app/a11y.css");
const globalCss = read("app/global.css");
const shell = read("components/site-shell.tsx");
const page = read("app/docs/[[...slug]]/page.tsx");

const LIGHT_RED =
	/html:not\(\.dark\) \{\s*--color-red-400: oklch\(([\d.]+) ([\d.]+) ([\d.]+)\);/;
const LIGHT_CARD = /--color-fd-card: oklch\(([\d.]+) ([\d.]+) ([\d.]+)\);/;
const LIGHT_PAGE =
	/--color-fd-background: oklch\(([\d.]+) ([\d.]+) ([\d.]+)\);/;
const RAIL_FOCUS =
	/\.rail-row:focus-visible \{[^}]*outline: 2px solid[^}]*outline-offset: -\d/;
const PHONE_TARGETS =
	/#nd-subnav :is\(a, button\),\s*#nd-sidebar-mobile :is\(a, button\) \{[^}]*min-width: 2\.75rem;[^}]*min-height: 2\.75rem;/;
const REDUCED_MOTION =
	/@media \(prefers-reduced-motion: reduce\) \{\s*#nd-sidebar-mobile\[data-state\] \{\s*animation-duration: 0\.01ms;/;
const API_TITLE = /const API_TITLE_CLASS =\s*"([^"]*)"/;
const ACTION = /const ACTION_CLASS = "([^"]*)"/;

/** The relative luminance (WCAG) of the first `oklch(l c h)` a pattern finds. */
function luminance(css: string, pattern: RegExp): number {
	const [l = Number.NaN, c = Number.NaN, h = Number.NaN] = (
		pattern.exec(css) ?? []
	)
		.slice(1)
		.map(Number);
	const a = c * Math.cos((h * Math.PI) / 180);
	const b = c * Math.sin((h * Math.PI) / 180);
	const long = (l + 0.396_337_777_4 * a + 0.215_803_757_3 * b) ** 3;
	const medium = (l - 0.105_561_345_8 * a - 0.063_854_172_8 * b) ** 3;
	const short = (l - 0.089_484_177_5 * a - 1.291_485_548 * b) ** 3;
	const channel = (value: number): number => Math.min(1, Math.max(0, value));
	const red = channel(
		4.076_741_662_1 * long - 3.307_711_591_3 * medium + 0.230_969_929_2 * short
	);
	const green = channel(
		-1.268_438_004_6 * long + 2.609_757_401_1 * medium - 0.341_319_396_5 * short
	);
	const blue = channel(
		-0.004_196_086_3 * long - 0.703_418_614_7 * medium + 1.707_614_701 * short
	);
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: number, second: number): number {
	const [low = 0, high = 0] = [first, second].sort((x, y) => x - y);
	return (high + 0.05) / (low + 0.05);
}

describe("docs accessibility styles", () => {
	test("global.css loads the rules", () => {
		expect(globalCss).toContain('@import "./a11y.css";');
	});

	test("the red of a required field reads on the light page and card", () => {
		const red = luminance(a11y, LIGHT_RED);
		for (const surface of [LIGHT_PAGE, LIGHT_CARD]) {
			expect(
				contrast(red, luminance(globalCss, surface))
			).toBeGreaterThanOrEqual(4.5);
		}
	});

	test("a focused rail row has a ring inside its edges", () => {
		expect(a11y).toMatch(RAIL_FOCUS);
	});

	test("the phone's top bar and menu have 44px targets", () => {
		expect(a11y).toMatch(PHONE_TARGETS);
	});

	test("the phone menu does not slide with reduced motion, but still ends", () => {
		expect(a11y).toMatch(REDUCED_MOTION);
	});

	test("the skip link comes before the rail, shows with focus and has a target", () => {
		const link = shell.indexOf("Skip to content\n");
		expect(link).toBeGreaterThan(-1);
		expect(link).toBeLessThan(shell.indexOf("<SiteRail />"));
		expect(shell).toContain("focus:not-sr-only");
		expect(shell).toContain('contentId = "nd-page"');
		expect(read("app/(home)/layout.tsx")).toContain('contentId="docs-home"');
		expect(read("app/(home)/page.tsx")).toContain('id="docs-home"');
	});

	test("an API page's title keeps its own case", () => {
		const title = API_TITLE.exec(page)?.[1] ?? "uppercase";
		expect(title.split(" ")).not.toContain("uppercase");
	});

	test("the buttons under a title never break a name in two", () => {
		const classes = ACTION.exec(page)?.[1]?.split(" ") ?? [];
		expect(classes).toContain("whitespace-nowrap");
		expect(classes).toContain("pointer-coarse:min-h-11");
		expect(page).toContain(
			'className="flex flex-wrap items-center gap-2 pb-4"'
		);
	});

	test("dark mode is the site's black in the Christmas season too", () => {
		expect(globalCss).not.toContain("data-season");
		expect(read("app/layout.tsx")).not.toContain("data-season");
	});
});
