/// <reference types="bun" />
// WCAG 1.4.11: a chart's lines, bars and key dots carry meaning, so each chart
// colour keeps 3:1 against the page and the cards the charts sit on.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");
const BLOCKS = {
	dark: css.slice(css.indexOf(".dark {"), css.indexOf("@theme inline")),
	light: css.slice(css.indexOf(":root"), css.indexOf(".dark {")),
};

/** The WCAG luminance of an `oklch(l c h)` token (clamped to sRGB). */
function luminance(block: string, name: string): number {
	const match = block.match(
		new RegExp(`--${name}:\\s*oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`)
	);
	if (!match) {
		throw new Error(`--${name} not found`);
	}
	const [l, c, h] = [Number(match[1]), Number(match[2]), Number(match[3])];
	const a = c * Math.cos((h * Math.PI) / 180);
	const b = c * Math.sin((h * Math.PI) / 180);
	const l1 = (l + 0.396_337_777_4 * a + 0.215_803_757_3 * b) ** 3;
	const m1 = (l - 0.105_561_345_8 * a - 0.063_854_172_8 * b) ** 3;
	const s1 = (l - 0.089_484_177_5 * a - 1.291_485_548 * b) ** 3;
	const [red, green, blue] = [
		4.076_741_662_1 * l1 - 3.307_711_591_3 * m1 + 0.230_969_929_2 * s1,
		-1.268_438_004_6 * l1 + 2.609_757_401_1 * m1 - 0.341_319_396_5 * s1,
		-0.004_196_086_3 * l1 - 0.703_418_614_7 * m1 + 1.707_614_701 * s1,
	].map((x) => Math.min(1, Math.max(0, x)));
	return 0.2126 * (red ?? 0) + 0.7152 * (green ?? 0) + 0.0722 * (blue ?? 0);
}

describe("chart colours", () => {
	for (const [theme, block] of Object.entries(BLOCKS)) {
		for (const chart of [1, 2, 3, 4, 5]) {
			for (const surface of ["background", "card"]) {
				test(`${theme}: --chart-${chart} vs --${surface} ≥ 3:1`, () => {
					const [hi = 0, lo = 0] = [
						luminance(block, `chart-${chart}`),
						luminance(block, surface),
					].sort((x, y) => y - x);
					expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(3);
				});
			}
		}
	}
});
