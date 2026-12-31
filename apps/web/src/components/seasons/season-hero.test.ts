import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { SeasonHero, titleFit } from "./season-hero";

/** The word's width in em, at the end of the `calc()`. */
const EMS = /\/ ([\d.]+)\)$/;
/** A light that moves as a picture of its own. */
const LIGHT_PICTURE = /<svg[^>]*class="tf2-lit tf2-lit--team"/;
/** A light that moves on a part of an SVG. */
const LIGHT_IN_PICTURE = /<(?:ellipse|g|path)[^>]*class="tf2-(?:halo|lit)/;

describe("titleFit: the Seasons title stays clear of the banner (#746)", () => {
	test("the longest word sets the size: the header less the banner's room", () => {
		expect(titleFit("Christmas Season")).toBe(
			"calc((100cqi - var(--crest-room, 100px)) / 7.20)"
		);
	});

	test("a longer word gets smaller type", () => {
		const ems = (name: string) => Number(titleFit(name).match(EMS)?.[1]);
		expect(ems("Thanksgiving")).toBeGreaterThan(ems("Christmas Season"));
		expect(ems("May  Day")).toBe(ems("May"));
	});

	test("an empty name never divides by zero", () => {
		expect(titleFit("")).toContain("/ 0.80)");
	});
});

describe("SeasonHero: nothing jumps while its HTML comes in (#1459)", () => {
	const html = renderToStaticMarkup(
		createElement(SeasonHero, {
			season: {
				endsAt: "2026-12-31T00:00:00.000Z",
				name: "",
				number: 1,
				startsAt: "2026-12-01T00:00:00.000Z",
				status: "frozen",
			},
			signedIn: true,
			standing: null,
		})
	);

	test("the drift on the floor comes after every word of the banner", () => {
		const lastWords = html.indexOf("You earned no XP in this season.");
		expect(lastWords).toBeGreaterThan(html.indexOf("season-hero-title"));
		for (const scenery of ["xmas-drift", "xmas-garland", "season-hero-crest"]) {
			expect(html.indexOf(scenery)).toBeGreaterThan(lastWords);
		}
	});

	test("the garland's lights fade as whole pictures, never inside one", () => {
		// Inside, each step of a light draws every needle of the boughs again.
		expect(html).toMatch(LIGHT_PICTURE);
		expect(html).not.toMatch(LIGHT_IN_PICTURE);
	});
});

describe("SeasonHero: a season that is over (#4346)", () => {
	const hero = (status: "active" | "frozen", signedIn: boolean) =>
		renderToStaticMarkup(
			createElement(SeasonHero, {
				season: {
					endsAt: "2026-01-31T00:00:00.000Z",
					name: "",
					number: 1,
					startsAt: "2026-01-01T00:00:00.000Z",
					status,
				},
				signedIn,
				standing: null,
			})
		);

	test("nothing is final until the standings are frozen", () => {
		expect(hero("active", false)).toContain("Counting the final results");
		expect(hero("active", false)).not.toContain("finished on");
		expect(hero("active", true)).toContain("You earned no XP in this season.");
		expect(hero("frozen", false)).toContain("Final standings");
		expect(hero("frozen", false)).toContain("rank you finished on");
	});
});
