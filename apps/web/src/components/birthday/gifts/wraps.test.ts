import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import {
	BIRTHDAY_WRAP_LABELS,
	BIRTHDAY_WRAPS,
	DEFAULT_BIRTHDAY_WRAP,
} from "@hype/contracts/birthday-gifts";

import {
	BIRTHDAY_UNWRAP_MS,
	BIRTHDAY_UNWRAP_REDUCED_MS,
	BIRTHDAY_WRAP_CHOICES,
	unwrapDelay,
} from "./wraps";

const DIR = new URL("./", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, DIR), "utf8");

/** The Designer's art and its stylesheet; the stylesheet of the components around it. */
const ART_TSX = read("gift-wrap-art.tsx");
const ART_CSS = read("gift-wrap-art.css");
const GIFTS_CSS = read("birthday-gifts.css");

const COMMENT_RE = /\/\*[\s\S]*?\*\//g;
const KEYFRAMES_RE = /@keyframes\s+([\w-]+)/g;
const CLASS_RE = /\.([a-z][\w-]*)/g;
const REDUCED_RE = /@media\s*\(prefers-reduced-motion:\s*reduce\)/;
const UNWRAP_MS_RE = /--bgift-ms:\s*(\d+)ms;/;
const FADE_RE = /animation:\s*bgift-fade\s+([\d.]+)(m?s)\b/;
/** Theme classes the stylesheets may select on (the site's dark mode). */
const THEME_CLASSES = new Set(["dark"]);

const code = (css: string) => css.replace(COMMENT_RE, "");
const keyframesOf = (css: string) =>
	new Set([...code(css).matchAll(KEYFRAMES_RE)].map((m) => m[1] as string));
const classesOf = (css: string) =>
	new Set(
		[...code(css).matchAll(CLASS_RE)]
			.map((m) => m[1] as string)
			.filter((name) => !THEME_CLASSES.has(name))
	);
const toMs = (value: string, unit: string) =>
	unit === "s" ? Number(value) * 1000 : Number(value);

describe("wrapping papers", () => {
	test("every paper of the contract can be picked, with its label, in order", () => {
		expect(BIRTHDAY_WRAP_CHOICES.map((c) => c.wrap)).toEqual([
			...BIRTHDAY_WRAPS,
		]);
		for (const choice of BIRTHDAY_WRAP_CHOICES) {
			expect(choice.label).toBe(BIRTHDAY_WRAP_LABELS[choice.wrap]);
		}
		expect(BIRTHDAY_WRAPS).toContain(DEFAULT_BIRTHDAY_WRAP);
	});

	test("every paper has its rule in gift-wrap-art.css and its drawing in the art", () => {
		for (const wrap of BIRTHDAY_WRAPS) {
			expect(ART_CSS).toContain(`[data-wrap="${wrap}"]`);
			if (wrap !== DEFAULT_BIRTHDAY_WRAP) {
				// The default paper is the art's `default:` branch.
				expect(ART_TSX).toContain(`case "${wrap}":`);
			}
		}
		expect(ART_TSX).toContain(`wrap === "${DEFAULT_BIRTHDAY_WRAP}"`);
	});
});

describe("unwrap timing", () => {
	test("the unwrap time is the stylesheet's --bgift-ms", () => {
		const match = ART_CSS.match(UNWRAP_MS_RE);
		expect(match).not.toBeNull();
		expect(Number(match?.[1])).toBe(BIRTHDAY_UNWRAP_MS);
		expect(BIRTHDAY_UNWRAP_MS).toBe(1400);
		expect(unwrapDelay(false)).toBe(BIRTHDAY_UNWRAP_MS);
	});

	test("with reduced motion the wait is the bgift-fade time", () => {
		const reduced = ART_CSS.slice(ART_CSS.search(REDUCED_RE));
		const match = reduced.match(FADE_RE);
		expect(match).not.toBeNull();
		expect(toMs(match?.[1] ?? "", match?.[2] ?? "")).toBe(
			BIRTHDAY_UNWRAP_REDUCED_MS
		);
		expect(BIRTHDAY_UNWRAP_REDUCED_MS).toBe(400);
		expect(unwrapDelay(true)).toBe(BIRTHDAY_UNWRAP_REDUCED_MS);
	});
});

describe("gift stylesheets", () => {
	test("both keep the bgift- prefix on classes and keyframes", () => {
		for (const css of [ART_CSS, GIFTS_CSS]) {
			const names = [...keyframesOf(css), ...classesOf(css)];
			expect(names.length).toBeGreaterThan(0);
			for (const name of names) {
				expect(name).toStartWith("bgift-");
			}
		}
	});

	test("no class or keyframe is defined in both", () => {
		const artKeyframes = keyframesOf(ART_CSS);
		const artClasses = classesOf(ART_CSS);
		expect(
			[...keyframesOf(GIFTS_CSS)].filter((k) => artKeyframes.has(k))
		).toEqual([]);
		expect([...classesOf(GIFTS_CSS)].filter((c) => artClasses.has(c))).toEqual(
			[]
		);
	});

	test("both have a reduced motion block", () => {
		expect(ART_CSS).toMatch(REDUCED_RE);
		expect(GIFTS_CSS).toMatch(REDUCED_RE);
	});

	test("the art carries its own stylesheet wherever it is used", () => {
		expect(ART_TSX).toContain('import "./gift-wrap-art.css";');
	});

	test("every component that uses a class of birthday-gifts.css imports it", () => {
		const own = [...classesOf(GIFTS_CSS)];
		const files = readdirSync(DIR, { recursive: true, encoding: "utf8" })
			.map((name) => name.split("\\").join("/"))
			.filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"));
		const users = files.filter((name) =>
			own.some((c) => read(name).includes(c))
		);
		expect(users.length).toBeGreaterThan(0);
		for (const name of users) {
			const depth = name.split("/").length - 1;
			const path = `${depth === 0 ? "./" : "../".repeat(depth)}birthday-gifts.css`;
			expect({
				file: name,
				imports: read(name).includes(`import "${path}";`),
			}).toEqual({
				file: name,
				imports: true,
			});
		}
	});
});
