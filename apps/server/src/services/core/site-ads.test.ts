// Who the website may show an ad to (titantf/titan#953).
import { describe, expect, test } from "bun:test";
import { AGE_BRACKETS, MINOR_IN_GAME } from "@hype/contracts/age";

import { isPlus } from "./settings";
import { showsSiteAds } from "./site-ads";

const DAY = 86_400_000;

describe("showsSiteAds", () => {
	test("a player without Titan+ who is not under 18", () => {
		expect(showsSiteAds({ ageBracket: "18plus", plus: false })).toBe(true);
		// The game's rule too: 16 or older, never said "under 18".
		expect(showsSiteAds({ ageBracket: "16plus", plus: false })).toBe(true);
	});

	test("never a player who said they are under 18, on the site or in game", () => {
		for (const ageBracket of ["under16", "under18", MINOR_IN_GAME]) {
			expect(showsSiteAds({ ageBracket, plus: false })).toBe(false);
		}
	});

	test("never while the age is unknown", () => {
		for (const ageBracket of [null, undefined, "", "adult"]) {
			expect(showsSiteAds({ ageBracket, plus: false })).toBe(false);
		}
	});

	test("never a Titan+ member or staff, whatever their age", () => {
		const member = { plusUntil: new Date(Date.now() + DAY) };
		for (const plus of [isPlus(member, "user"), isPlus(null, "mod")]) {
			for (const ageBracket of AGE_BRACKETS) {
				expect(showsSiteAds({ ageBracket, plus })).toBe(false);
			}
		}
	});

	test("again once Titan+ has run out", () => {
		const plus = isPlus({ plusUntil: new Date(Date.now() - DAY) }, "user");
		expect(showsSiteAds({ ageBracket: "18plus", plus })).toBe(true);
	});
});
