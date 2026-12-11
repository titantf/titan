import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
	BIRTHDAY_FLAIR,
	BIRTHDAY_HAT_YEARS,
	birthdayHatId,
} from "@hype/contracts/flair-birthday";
import { renderToStaticMarkup } from "react-dom/server";

import { HatArt } from "./hat-art";
import { BIRTHDAY_HAT_SHAPES } from "./hats-birthday";

const read = (file: string) =>
	readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const css = read("flair-birthday.css");
const KEYFRAMES_RE = /@keyframes\s+(?<name>[\w-]+)/gu;

describe("birthday hats", () => {
	test("keyframe names are their own (a shared name would restyle other flair)", () => {
		const names = (file: string) =>
			[...read(file).matchAll(KEYFRAMES_RE)].map((m) => m[1]);
		const others = new Set(
			[
				// index.css's own rules, split into these sheets
				"rail.css",
				"site-looks.css",
				"item-frame.css",
				"like-heart.css",
				"site-alert.css",
				"seasonal.css",
				"plus-titan.css",
				"micro.css",
				"flair.css",
				"flair-hats.css",
				"flair-warpaints.css",
				"flair-effects.css",
				"level-badges.css",
			].flatMap(names)
		);
		const mine = names("flair-birthday.css");
		expect(mine.length).toBeGreaterThan(0);
		expect(mine.filter((n) => others.has(n))).toEqual([]);
	});

	test("every year has its own drawing and its own colours", () => {
		const drawings = BIRTHDAY_HAT_YEARS.map((year) =>
			renderToStaticMarkup(<HatArt id={birthdayHatId(year)} />)
		);
		for (const [i, year] of BIRTHDAY_HAT_YEARS.entries()) {
			expect(drawings[i]).toContain(`flair-hat--birthday-${year}`);
			expect(css).toContain(`.flair-hat--birthday-${year} {`);
		}
		// No two years draw the same hat (ignoring the class names).
		const bodies = drawings.map((d) => d.replace(/class="[^"]*"/gu, ""));
		expect(new Set(bodies).size).toBe(bodies.length);
	});

	test("drawings and catalogue match one to one", () => {
		expect(Object.keys(BIRTHDAY_HAT_SHAPES).sort()).toEqual(
			BIRTHDAY_HAT_YEARS.map((y) => `birthday-${y}`).sort()
		);
	});

	test("animated hats have moving parts; still ones have none", () => {
		for (const item of BIRTHDAY_FLAIR) {
			const svg = renderToStaticMarkup(<HatArt id={item.id} />);
			expect(svg.includes("flair-part")).toBe(item.animated);
			expect(svg.includes("flair-anim")).toBe(item.animated);
		}
	});
});
