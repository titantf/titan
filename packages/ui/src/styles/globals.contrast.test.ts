/// <reference types="bun" />
// WCAG AA guard for the light-theme state tokens: they are used as text on
// white (`text-success`) and on their own tints (`bg-destructive/10
// text-destructive` in Badge/Button), so each must keep ≥ 4.5:1 there.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");
const light = css.slice(css.indexOf(":root"), css.indexOf(".dark {"));

function token(name: string): [number, number, number] {
	const match = light.match(
		new RegExp(`--${name}:\\s*oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`)
	);
	if (!match) {
		throw new Error(`--${name} not found`);
	}
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** OKLCH → linear sRGB (clamped). */
function toLinear([l, c, h]: [number, number, number]): number[] {
	const a = c * Math.cos((h * Math.PI) / 180);
	const b = c * Math.sin((h * Math.PI) / 180);
	const l1 = (l + 0.396_337_777_4 * a + 0.215_803_757_3 * b) ** 3;
	const m1 = (l - 0.105_561_345_8 * a - 0.063_854_172_8 * b) ** 3;
	const s1 = (l - 0.089_484_177_5 * a - 1.291_485_548 * b) ** 3;
	return [
		4.076_741_662_1 * l1 - 3.307_711_591_3 * m1 + 0.230_969_929_2 * s1,
		-1.268_438_004_6 * l1 + 2.609_757_401_1 * m1 - 0.341_319_396_5 * s1,
		-0.004_196_086_3 * l1 - 0.703_418_614_7 * m1 + 1.707_614_701 * s1,
	].map((x) => Math.min(1, Math.max(0, x)));
}

const encode = (x: number) =>
	x <= 0.003_130_8 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
const decode = (x: number) =>
	x <= 0.040_45 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
const luminance = (lin: number[]) =>
	0.2126 * (lin[0] ?? 0) + 0.7152 * (lin[1] ?? 0) + 0.0722 * (lin[2] ?? 0);
const ratio = (a: number[], b: number[]) => {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
};
/** `color/alpha` composited on white, as the browser blends (sRGB space). */
const tint = (lin: number[], alpha: number) =>
	lin.map((x) => decode(alpha * encode(x) + (1 - alpha)));

const WHITE = [1, 1, 1];

describe("light state tokens", () => {
	for (const name of ["destructive", "success", "warning"]) {
		test(`--${name} text is AA on white and on its /10 tint`, () => {
			const color = toLinear(token(name));
			expect(ratio(color, WHITE)).toBeGreaterThanOrEqual(4.5);
			expect(ratio(color, tint(color, 0.1))).toBeGreaterThanOrEqual(4.5);
		});
	}

	test("destructive button hover (/20 tint) stays AA", () => {
		const color = toLinear(token("destructive"));
		expect(ratio(color, tint(color, 0.2))).toBeGreaterThanOrEqual(4.5);
	});
});

// WCAG 1.4.11: focus indicators need ≥ 3:1 against what they sit on. The
// primitives draw `ring-ring` / `outline-ring` at full opacity (no `/50`, see
// focus-ring.test.ts), so the token itself must clear 3:1 on the page and on
// the sidebar surface, in both themes.
const dark = css.slice(css.indexOf(".dark {"), css.indexOf("@theme inline"));

function tokenIn(block: string, name: string): [number, number, number] {
	const match = block.match(
		new RegExp(`--${name}:\\s*oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`)
	);
	if (!match) {
		throw new Error(`--${name} not found`);
	}
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}

describe("focus ring tokens", () => {
	for (const [theme, block] of [
		["light", light],
		["dark", dark],
	] as const) {
		for (const [ring, surface] of [
			["ring", "background"],
			["ring", "card"],
			["ring", "popover"],
			["sidebar-ring", "sidebar"],
		] as const) {
			test(`${theme}: --${ring} vs --${surface} ≥ 3:1`, () => {
				const contrast = ratio(
					toLinear(tokenIn(block, ring)),
					toLinear(tokenIn(block, surface))
				);
				expect(contrast).toBeGreaterThanOrEqual(3);
			});
		}
	}
});

// Accent colours (`[data-accent]`, plus Titan blue, the default): the brand
// fill must carry its ink at AA, the brand text must be AA on the page, card,
// popover and muted fill, and the focus ring must keep 3:1 on every surface,
// in light, in dark (full black) and in dim dark (`[data-depth="dim"]`).
function teamBlock(selector: string): string {
	const start = css.indexOf(`${selector} {`);
	if (start < 0) {
		throw new Error(`${selector} not found`);
	}
	return css.slice(start, css.indexOf("}", start));
}

const dimBlock = teamBlock('.dark[data-depth="dim"]');
/** A dim surface: the dim block's value where it sets one, else the dark one. */
function dimToken(name: string): [number, number, number] {
	return dimBlock.includes(`--${name}:`)
		? tokenIn(dimBlock, name)
		: tokenIn(dark, name);
}

const ACCENT_IDS = [
	"titan",
	"red",
	"yellow",
	"green",
	"cyan",
	"teal",
	"blue",
	"indigo",
	"purple",
	"pink",
	"orange",
	"brown",
];

describe("accent colours", () => {
	for (const accent of ACCENT_IDS) {
		const lightAccent =
			accent === "titan"
				? light
				: teamBlock(`[data-accent="${accent}"] .light`);
		const darkAccent =
			accent === "titan" ? dark : teamBlock(`.dark[data-accent="${accent}"]`);

		test(`${accent}: ink on the brand fill ≥ 4.5:1`, () => {
			const contrast = ratio(
				toLinear(tokenIn(lightAccent, "brand-foreground")),
				toLinear(tokenIn(lightAccent, "brand"))
			);
			expect(contrast).toBeGreaterThanOrEqual(4.5);
		});

		for (const [theme, surfaceOf, block] of [
			["light", (n: string) => tokenIn(light, n), lightAccent],
			["dark", (n: string) => tokenIn(dark, n), darkAccent],
			["dim", dimToken, darkAccent],
		] as const) {
			for (const surface of ["background", "card", "popover", "muted"]) {
				test(`${accent} ${theme}: --brand-text vs --${surface} ≥ 4.5:1`, () => {
					const contrast = ratio(
						toLinear(tokenIn(block, "brand-text")),
						toLinear(surfaceOf(surface))
					);
					expect(contrast).toBeGreaterThanOrEqual(4.5);
				});
			}
			for (const [ring, surface] of [
				["ring", "background"],
				["ring", "card"],
				["sidebar-ring", "sidebar"],
			] as const) {
				test(`${accent} ${theme}: --${ring} vs --${surface} ≥ 3:1`, () => {
					const contrast = ratio(
						toLinear(tokenIn(block, ring)),
						toLinear(surfaceOf(surface))
					);
					expect(contrast).toBeGreaterThanOrEqual(3);
				});
			}
		}
	}
});

// Dim dark keeps body and secondary text AA on each of its surfaces.
describe("dim dark text", () => {
	for (const text of ["foreground", "muted-foreground"]) {
		for (const surface of [
			"background",
			"card",
			"popover",
			"muted",
			"accent",
		]) {
			test(`--${text} vs dim --${surface} ≥ 4.5:1`, () => {
				const contrast = ratio(
					toLinear(tokenIn(dark, text)),
					toLinear(dimToken(surface))
				);
				expect(contrast).toBeGreaterThanOrEqual(4.5);
			});
		}
	}
});

// Borderless surfaces: secondary copy (`text-muted-foreground`) sits on the
// page, on a card, on a tinted box inside a card and on that box hovered.
// It keeps AA on each of them.
describe("light muted text on the fill surfaces", () => {
	const ink = toLinear(token("muted-foreground"));
	const foreground = toLinear(token("foreground"));
	const card = toLinear(token("card"));
	/** A see-through layer of ink (`--tint`) over a surface. */
	const tinted = (surface: number[], alpha: number) =>
		surface.map((x, i) =>
			decode(alpha * encode(foreground[i] ?? 0) + (1 - alpha) * encode(x))
		);
	const surfaces: [string, number[]][] = [
		["the page", WHITE],
		["a card", card],
		["a tint in a card", tinted(card, 0.045)],
		["a hovered tint in a card", tinted(card, 0.09)],
		["a muted fill", toLinear(token("muted"))],
	];
	for (const [name, surface] of surfaces) {
		test(`--muted-foreground is AA on ${name}`, () => {
			expect(ratio(ink, surface)).toBeGreaterThanOrEqual(4.5);
		});
	}
});

// Classic Titan (`.dark[data-depth="classic"]`, classic.css): the old site's
// blue slate. Its surfaces are lighter than dim ones, so body, secondary,
// accent and state text and the focus rings are checked on each of them.
const classicCss = readFileSync(
	new URL("./classic.css", import.meta.url),
	"utf8"
);

function classicBlock(selector: string): string | null {
	const start = classicCss.indexOf(`${selector} {`);
	return start < 0
		? null
		: classicCss.slice(start, classicCss.indexOf("}", start));
}

const classicMain = classicBlock('.dark[data-depth="classic"]');
const classicDefault = classicBlock(
	'.dark[data-depth="classic"]:not([data-accent])'
);
if (!(classicMain && classicDefault)) {
	throw new Error("the Classic Titan blocks are missing from classic.css");
}

/** A classic token: the classic block's value where it sets one, else the dark one. */
function classicToken(name: string): [number, number, number] {
	return classicMain?.includes(`--${name}:`)
		? tokenIn(classicMain, name)
		: tokenIn(dark, name);
}

/** `color` at `alpha` over `surface`, as the browser blends (sRGB space). */
const over = (color: number[], alpha: number, surface: number[]) =>
	surface.map((x, i) =>
		decode(alpha * encode(color[i] ?? 0) + (1 - alpha) * encode(x))
	);

/** The dark theme's see-through `--tint` / `--tint-strong`: oklch(1 0.03 245). */
const TINT_INK = toLinear([1, 0.03, 245]);

describe("classic text", () => {
	const surfaces: [string, number[]][] = [
		...["background", "card", "popover", "muted", "accent"].map(
			(name) => [name, toLinear(classicToken(name))] as [string, number[]]
		),
		[
			"a hovered tint (12%) in a popover",
			over(TINT_INK, 0.12, toLinear(classicToken("popover"))),
		],
	];
	for (const text of ["foreground", "muted-foreground"]) {
		for (const [name, surface] of surfaces) {
			test(`--${text} vs classic ${name} ≥ 4.5:1`, () => {
				expect(
					ratio(toLinear(classicToken(text)), surface)
				).toBeGreaterThanOrEqual(4.5);
			});
		}
	}
	for (const [text, surface] of [
		["primary-foreground", "primary"],
		["sidebar-foreground", "sidebar"],
		["sidebar-accent-foreground", "sidebar-accent"],
	] as const) {
		test(`--${text} vs classic --${surface} ≥ 4.5:1`, () => {
			expect(
				ratio(toLinear(classicToken(text)), toLinear(classicToken(surface)))
			).toBeGreaterThanOrEqual(4.5);
		});
	}
});

// Text on its own tint: /10 everywhere, /20 where the app uses it (dark
// destructive buttons, badges and pills on the page or a card, and the
// destructive menu item's focus inside a popover).
describe("classic state colours", () => {
	for (const name of ["destructive", "success", "warning"]) {
		const color = toLinear(classicToken(name));
		for (const surface of ["background", "card", "popover"]) {
			const base = toLinear(classicToken(surface));
			const strong = surface !== "popover" || name === "destructive";
			test(`--${name} text vs classic --${surface} and its tints ≥ 4.5:1`, () => {
				expect(ratio(color, base)).toBeGreaterThanOrEqual(4.5);
				expect(ratio(color, over(color, 0.1, base))).toBeGreaterThanOrEqual(
					4.5
				);
				if (strong) {
					expect(ratio(color, over(color, 0.2, base))).toBeGreaterThanOrEqual(
						4.5
					);
				}
			});
		}
	}
});

describe("classic accent colours", () => {
	for (const accent of ACCENT_IDS) {
		const block =
			accent === "titan"
				? classicDefault
				: (classicBlock(
						`.dark[data-depth="classic"][data-accent="${accent}"]`
					) ?? teamBlock(`.dark[data-accent="${accent}"]`));
		if (accent === "titan") {
			test("titan classic: ink on the old link blue ≥ 4.5:1", () => {
				expect(
					ratio(
						toLinear(tokenIn(classicDefault, "brand-foreground")),
						toLinear(tokenIn(classicDefault, "brand"))
					)
				).toBeGreaterThanOrEqual(4.5);
			});
		}
		for (const surface of ["background", "card", "popover", "muted"]) {
			test(`${accent} classic: --brand-text vs --${surface} ≥ 4.5:1`, () => {
				expect(
					ratio(
						toLinear(tokenIn(block, "brand-text")),
						toLinear(classicToken(surface))
					)
				).toBeGreaterThanOrEqual(4.5);
			});
		}
		for (const [ring, surface] of [
			["ring", "background"],
			["ring", "card"],
			["ring", "popover"],
			["sidebar-ring", "sidebar"],
		] as const) {
			test(`${accent} classic: --${ring} vs --${surface} ≥ 3:1`, () => {
				expect(
					ratio(toLinear(tokenIn(block, ring)), toLinear(classicToken(surface)))
				).toBeGreaterThanOrEqual(3);
			});
		}
	}

	test("chart colours 1 to 5 vs classic --popover ≥ 3:1", () => {
		const popover = toLinear(classicToken("popover"));
		for (const chart of ["chart-1", "chart-2", "chart-3", "chart-4"]) {
			const source = chart === "chart-1" ? classicDefault : dark;
			expect(
				ratio(toLinear(tokenIn(source, chart)), popover)
			).toBeGreaterThanOrEqual(3);
		}
		expect(
			ratio(toLinear(classicToken("chart-5")), popover)
		).toBeGreaterThanOrEqual(3);
	});
});
