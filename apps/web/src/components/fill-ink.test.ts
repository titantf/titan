/// <reference types="bun" />

/**
 * Words on a coloured fill, and coloured words on a card, are readable (WCAG
 * AA, 4.5:1): the contract kinds, the team tags, the game mode tags and the
 * live count on the Play page's picture. If this fails: give the colour the
 * other ink, or shift the lightness of the text pair.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	contrastRatio,
	MIN_CONTRAST,
	mix,
	type Rgb,
	WHITE,
} from "@/lib/contrast";

import { KIND } from "./contracts-hub/kind-meta";
import { TEAM } from "./contracts-hub/team-contracts-board";

const ROOT = join(import.meta.dir, "../../../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const TOKENS = read("packages/ui/src/styles/globals.css");
const MODES = read("apps/web/src/servers.css");
const HERO = read("apps/web/src/servers-play.css");

const OKLCH = /oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g;
const ACCENT = /var\((--accent-[a-z]+)\)/;
const MODE_RULE = /((?:\[data-mode[^\]]*\],?\s*)+)\{([^}]*)\}/g;
const MODE_FILL = /--mode:\s*([^;]+);/;
const MODE_INK = /--mode-ink:\s*([^;]+);/;
const DIM = /oklch\(([\d.]+) ([\d.]+) ([\d.]+) \/ ([\d.]+)\);/;
const CORNER = /at 0 0, oklch\(0 0 0 \/ ([\d.]+)\) 50%/;
const SPACES = /\s+/g;
/** The words of the count: the hero's white at `opacity-90`. */
const COUNT_ALPHA = 0.96 * 0.9;

/** One OKLCH colour as 8-bit sRGB, clamped like the browser does. */
function toSrgb(l: number, c: number, h: number): Rgb {
	const a = c * Math.cos((h * Math.PI) / 180);
	const b = c * Math.sin((h * Math.PI) / 180);
	const x = (l + 0.396_337_777_4 * a + 0.215_803_757_3 * b) ** 3;
	const y = (l - 0.105_561_345_8 * a - 0.063_854_172_8 * b) ** 3;
	const z = (l - 0.089_484_177_5 * a - 1.291_485_548 * b) ** 3;
	const encode = (v: number) => {
		const lin = Math.min(1, Math.max(0, v));
		return (
			255 *
			(lin <= 0.003_130_8 ? 12.92 * lin : 1.055 * lin ** (1 / 2.4) - 0.055)
		);
	};
	return [
		encode(4.076_741_662_1 * x - 3.307_711_591_3 * y + 0.230_969_929_2 * z),
		encode(-1.268_438_004_6 * x + 2.609_757_401_1 * y - 0.341_319_396_5 * z),
		encode(-0.004_196_086_3 * x - 0.703_418_614_7 * y + 1.707_614_701 * z),
	];
}

/** Every `oklch(l c h)` in a CSS value, in order. */
const coloursOf = (value: string): Rgb[] =>
	[...value.matchAll(OKLCH)].map((m) =>
		toSrgb(Number(m[1]), Number(m[2]), Number(m[3]))
	);

function first(value: string): Rgb {
	const [colour] = coloursOf(value);
	if (!colour) {
		throw new Error(`No oklch colour in "${value}"`);
	}
	return colour;
}

/** The first value of a token after `from` in globals.css. */
function token(name: string, from = ":root"): Rgb {
	const block = TOKENS.slice(TOKENS.indexOf(from));
	const at = block.indexOf(`${name}: oklch(`);
	if (at < 0) {
		throw new Error(`${name} not found`);
	}
	return first(block.slice(at, block.indexOf(";", at)));
}

/** "var(--accent-red)" as its colour. */
function paint(value: string): Rgb {
	const name = ACCENT.exec(value)?.[1];
	if (!name) {
		throw new Error(`"${value}" is no accent paint`);
	}
	return token(name);
}

describe("contract colours", () => {
	const cards = { dark: token("--card", ".dark {"), light: token("--card") };

	for (const [kind, look] of Object.entries(KIND)) {
		test(`${kind}: the ink reads on the tab`, () => {
			expect(
				contrastRatio(first(look.ink), paint(look.color))
			).toBeGreaterThanOrEqual(MIN_CONTRAST);
		});

		test(`${kind}: the stamp and stars read on a card in both themes`, () => {
			const [light, dark] = coloursOf(look.text);
			expect(contrastRatio(light ?? WHITE, cards.light)).toBeGreaterThanOrEqual(
				MIN_CONTRAST
			);
			expect(
				contrastRatio(dark ?? cards.dark, cards.dark)
			).toBeGreaterThanOrEqual(MIN_CONTRAST);
		});
	}

	for (const team of Object.values(TEAM)) {
		test(`${team.label}: the ink reads on the team tag`, () => {
			expect(
				contrastRatio(first(team.ink), paint(team.color))
			).toBeGreaterThanOrEqual(MIN_CONTRAST);
		});
	}
});

describe("game mode tags", () => {
	const rules = [...MODES.matchAll(MODE_RULE)].filter((rule) =>
		MODE_FILL.test(rule[2] ?? "")
	);
	const plainInk = MODE_INK.exec(rules[0]?.[2] ?? "")?.[1] ?? "";

	test("the first rule is the default and names an ink", () => {
		expect(rules.length).toBeGreaterThan(8);
		expect(rules[0]?.[1]?.trim()).toBe("[data-mode]");
		expect(plainInk).not.toBe("");
	});

	for (const [, selector = "", body = ""] of rules) {
		test(`${selector.replace(SPACES, " ").trim()} reads`, () => {
			const ink = MODE_INK.exec(body)?.[1] ?? plainInk;
			const fill = MODE_FILL.exec(body)?.[1] ?? "";
			expect(contrastRatio(first(ink), paint(fill))).toBeGreaterThanOrEqual(
				MIN_CONTRAST
			);
		});
	}
});

test("the Play page's live count reads on a white picture", () => {
	const scrim = HERO.slice(HERO.indexOf(".play-hero-scrim {"));
	const dim = DIM.exec(scrim)?.slice(1).map(Number) ?? [];
	const corner = Number(CORNER.exec(scrim)?.[1]);
	const [l = 1, c = 0, h = 0, alpha = 0] = dim;
	const shaded = mix(mix(WHITE, toSrgb(l, c, h), alpha), [0, 0, 0], corner);
	expect(
		contrastRatio(mix(shaded, WHITE, COUNT_ALPHA), shaded)
	).toBeGreaterThanOrEqual(MIN_CONTRAST);
});
