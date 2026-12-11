/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { MIN_CONTRAST } from "../name-color";
import { gradientInk, gradientSamples } from "./gradient-ink";
import { GRADIENT_LIST } from "./gradient-list";
import {
	displayColor,
	findGradient,
	GRADIENTS,
	gradientCss,
	gradientDeclaration,
	gradientPath,
	gradientSlug,
	gradientStops,
	randomGradient,
} from "./gradients";

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

describe("gradient list", () => {
	test("is the whole list of the old site", () => {
		expect(GRADIENT_LIST.length).toBe(356);
		expect(GRADIENT_LIST[0]).toEqual({
			colors: ["#c84e89", "#F15F79"],
			name: "Purple",
		});
		expect(GRADIENT_LIST.at(-1)).toEqual({
			colors: ["#003d4d", "#00c996"],
			name: "Visual Blue",
		});
	});

	test("every colour is a hex colour and every gradient has two or more", () => {
		for (const { colors, name } of GRADIENT_LIST) {
			expect(colors.length, name).toBeGreaterThanOrEqual(2);
			for (const color of colors) {
				expect(color, name).toMatch(HEX);
			}
		}
	});

	test("the data fixes of the port", () => {
		expect(findGradient("radioactive-heat")?.colors).toEqual([
			"#F7941E",
			"#72C6EF",
			"#00A651",
		]);
		const names = GRADIENT_LIST.map((g) => g.name);
		expect(names).toContain("Ed's Sunset Gradient");
		expect(names).toContain("80's Purple");
		expect(names).toContain("Andreuzza's");
		expect(names.filter((name) => name.includes("\\"))).toEqual([]);
	});

	test("names and slugs are unique, and slugs are URL-safe", () => {
		expect(new Set(GRADIENT_LIST.map((g) => g.name)).size).toBe(356);
		expect(new Set(GRADIENTS.map((g) => g.slug)).size).toBe(356);
		for (const { slug, name } of GRADIENTS) {
			expect(slug, name).toMatch(SLUG);
		}
	});
});

describe("slugs and the ?g= lookup", () => {
	test("slugs drop apostrophes, accents and symbols", () => {
		expect(gradientSlug("Ed's Sunset Gradient")).toBe("eds-sunset-gradient");
		expect(gradientSlug("Black Rosé")).toBe("black-rose");
		expect(gradientSlug("Royal Blue + Petrol")).toBe("royal-blue-petrol");
		expect(gradientSlug("Blue & Orange")).toBe("blue-orange");
	});

	test("finds a gradient by slug or by name", () => {
		expect(findGradient("ibtesam")?.name).toBe("Ibtesam");
		expect(findGradient("Black Rosé")?.slug).toBe("black-rose");
		expect(findGradient("black rose")?.name).toBe("Black Rosé");
		expect(findGradient("80s-purple")?.name).toBe("80's Purple");
		for (const gradient of GRADIENTS) {
			expect(findGradient(gradient.slug)).toBe(gradient);
		}
	});

	test("unknown or empty values find nothing", () => {
		expect(findGradient("no-such-gradient")).toBeUndefined();
		expect(findGradient("")).toBeUndefined();
		expect(findGradient(null)).toBeUndefined();
		expect(findGradient(undefined)).toBeUndefined();
		expect(findGradient("---")).toBeUndefined();
	});

	test("the shareable path opens the same gradient", () => {
		const gradient = findGradient("ibtesam");
		if (!gradient) {
			throw new Error("missing gradient");
		}
		const url = new URL(gradientPath(gradient), "https://titan.tf");
		expect(url.pathname).toBe("/gradient");
		expect(findGradient(url.searchParams.get("g"))).toBe(gradient);
	});
});

describe("random pick", () => {
	test("maps [0, 1) over the whole list", () => {
		expect(randomGradient(() => 0)).toBe(GRADIENTS[0] as never);
		expect(randomGradient(() => 0.999_999)).toBe(GRADIENTS.at(-1) as never);
		expect(randomGradient(() => 0.5).index).toBe(178);
	});

	test("never repeats the gradient it is told to skip", () => {
		const first = GRADIENTS[0]?.slug;
		const last = GRADIENTS.at(-1)?.slug;
		expect(randomGradient(() => 0, first).index).toBe(1);
		expect(randomGradient(() => 0.999_999, last).index).toBe(354);
		for (let i = 0; i < 356; i += 1) {
			const skip = GRADIENTS[i]?.slug;
			const pick = randomGradient(() => i / 356, skip);
			expect(pick.slug).not.toBe(skip as string);
		}
	});

	test("every gradient can come up, also with one skipped", () => {
		const seen = new Set<number>();
		for (let i = 0; i < 355; i += 1) {
			seen.add(randomGradient(() => (i + 0.5) / 355, "ibtesam").index);
		}
		expect(seen.size).toBe(355);
		expect(seen.has(1)).toBe(false);
	});

	test("uses Math.random by default", () => {
		expect(GRADIENTS).toContain(randomGradient());
	});
});

describe("CSS", () => {
	test("is the old page's colours, in capitals, left to right", () => {
		expect(gradientCss(findGradient("ibtesam") as never)).toBe(
			"linear-gradient(to right, #00F5A0, #00D9F5)"
		);
		expect(gradientCss(findGradient("sky") as never)).toBe(
			"linear-gradient(to right, #076585, #FFF)"
		);
		expect(displayColor("#c84e89")).toBe("#C84E89");
	});

	test("the copied CSS is a whole declaration", () => {
		expect(gradientDeclaration(findGradient("radioactive-heat") as never)).toBe(
			"background: linear-gradient(to right, #F7941E, #72C6EF, #00A651);"
		);
	});

	test("stops spread evenly from 0 to 100 percent", () => {
		expect(
			gradientStops(findGradient("hazel") as never).map((s) => s.position)
		).toEqual([0, 50, 100]);
		const rain = gradientStops(findGradient("after-the-rain") as never);
		expect(rain.map((s) => s.position)).toEqual([0, 20, 40, 60, 80, 100]);
		expect(new Set(rain.map((s) => s.position)).size).toBe(rain.length);
	});
});

describe("readable text", () => {
	test("samples the blends between the stops, not only the stops", () => {
		const samples = gradientSamples(["#FF0000", "#00FF00"]);
		expect(samples[0]).toEqual([255, 0, 0]);
		expect(samples.at(-1)).toEqual([0, 255, 0]);
		expect(samples.length).toBeGreaterThan(10);
	});

	test("picks black on light gradients and white on dark ones", () => {
		expect(gradientInk(["#ECE9E6", "#FFFFFF"])).toMatchObject({
			ink: "rgb(0 0 0)",
			veil: 0,
		});
		expect(gradientInk(["#000000", "#434343"])).toMatchObject({
			ink: "rgb(255 255 255)",
			veil: 0,
		});
	});

	test("adds a veil only where neither colour reads on its own", () => {
		const split = gradientInk(["#F0F2F0", "#000C40"]);
		expect(split.veil).toBeGreaterThan(0);
		expect(split.veil).toBeLessThanOrEqual(1);
	});

	test("every gradient reads at WCAG AA or better", () => {
		const low = GRADIENTS.filter(
			(g) => gradientInk(g.colors).contrast < MIN_CONTRAST
		).map((g) => g.name);
		expect(low).toEqual([]);
	});
});
