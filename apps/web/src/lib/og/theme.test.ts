/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { CARD_CACHE, cardCacheControl } from "./theme";

describe("cardCacheControl", () => {
	test("a card its player can hide is not served stale for long (#5056)", () => {
		for (const card of ["wishlist", "inventory", "loadout"] as const) {
			expect(cardCacheControl(CARD_CACHE[card])).toBe(
				"public, max-age=300, s-maxage=600, stale-while-revalidate=60"
			);
		}
	});

	test("a card that changes slowly is served stale while a new one is drawn", () => {
		expect(cardCacheControl(CARD_CACHE.item)).toBe(
			"public, max-age=300, s-maxage=86400, stale-while-revalidate=604800"
		);
	});
});
