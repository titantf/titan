/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { PlusLoyalty, trackFill } from "./plus-loyalty";
import { plusLoyalty } from "./plus-loyalty-model";

const CURRENT_TIER = /<li aria-current="step"[^>]*data-tier="([a-z]+)"/g;
const TAGS = /<[^>]+>/g;

const render = (months: number, active = true) =>
	renderToStaticMarkup(<PlusLoyalty active={active} months={months} />);

/** The desktop ladder's current tier(s), from `aria-current` + `data-tier`. */
const currentTiers = (html: string) =>
	[...html.matchAll(CURRENT_TIER)].map((m) => m[1]);

const text = (html: string) => html.replace(TAGS, " ").replace(/\s+/g, " ");

describe("PlusLoyalty", () => {
	test("marks the player's own place on the ladder", () => {
		const html = render(14);
		expect(currentTiers(html)).toEqual(["gold"]);
		const t = text(html);
		expect(t).toContain("1 year 2 months with Titan+");
		expect(t).toContain("10 months to Platinum");
		// The next step says how far it is; one marker says "You".
		expect(t).toContain("10 months to go");
		expect(html.match(/>You</g)?.length).toBe(2); // ladder + phone list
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
		expect(currentTiers(html)).toEqual(["titan"]);
		expect(text(html)).toContain("The top crest.");
	});

	test("promises no rewards for a tier", () => {
		const t = text(render(30)).toLowerCase();
		for (const word of ["reward", "frame", "nameplate", "banner", "trail"]) {
			expect(t).not.toContain(word);
		}
	});

	test("the track fills up to the player", () => {
		expect(trackFill(plusLoyalty(0))).toBe(0);
		expect(trackFill(plusLoyalty(1))).toBe(0);
		expect(trackFill(plusLoyalty(12))).toBeCloseTo(3 / 7);
		expect(trackFill(plusLoyalty(18))).toBeCloseTo((3 + 0.5) / 7);
		expect(trackFill(plusLoyalty(99))).toBe(1);
	});
});
