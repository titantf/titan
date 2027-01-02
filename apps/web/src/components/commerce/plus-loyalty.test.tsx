/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { PlusLoyalty } from "./plus-loyalty";

const CURRENT_TIER = /<li aria-current="step"[\s\S]*?data-tier="([a-z]+)"/g;
const TAGS = /<[^>]+>/g;

const render = (months: number, active = true) =>
	renderToStaticMarkup(<PlusLoyalty active={active} months={months} />);

/** The current crest(s), from `aria-current` and the `data-tier` in it. */
const currentTiers = (html: string) =>
	[...html.matchAll(CURRENT_TIER)].map((m) => m[1]);

const text = (html: string) => html.replace(TAGS, " ").replace(/\s+/g, " ");

describe("PlusLoyalty", () => {
	test("marks the player's own place on the timeline", () => {
		const html = render(14);
		expect(currentTiers(html)).toEqual(["gold"]);
		const t = text(html);
		expect(t).toContain("1 year 2 months with Titan+");
		expect(t).toContain("10 months to Platinum");
		// The next step says how far it is; one marker says "You".
		expect(t).toContain("10 months to go");
		expect(html.match(/>You</g)?.length).toBe(1);
	});

	test("before the first month: no crest yet, one month to Steel", () => {
		const html = render(0);
		expect(currentTiers(html)).toEqual([]);
		const t = text(html);
		expect(t).toContain("No crest yet");
		expect(t).toContain("0 months with Titan+");
		expect(t).toContain("1 month to Steel");
	});

	test("a lapsed player keeps the crest, paused", () => {
		const t = text(render(7, false));
		expect(t).toContain("Silver");
		expect(t).toContain("Paused. Renew and you carry on from 7 months.");
	});

	test("the top tier", () => {
		const html = render(61);
		const t = text(html);
		expect(t).toContain("Crest 8 of 8, done.");
		expect(t).toContain("The top crest.");
		expect(html.match(/>You</g)?.length).toBe(1);
	});

	test("promises no rewards for a tier", () => {
		const t = text(render(30)).toLowerCase();
		for (const word of ["reward", "frame", "nameplate", "banner", "trail"]) {
			expect(t).not.toContain(word);
		}
	});
});
