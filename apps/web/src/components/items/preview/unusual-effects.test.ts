import { describe, expect, test } from "bun:test";
import { WARDROBE } from "@hype/contracts/wardrobe-catalog";

import { LOST_EFFECTS } from "@/components/commerce/plus-lost-effects";

import { UNUSUAL_EFFECTS, unusualEffectOf } from "./unusual-effects";

const unusuals = WARDROBE.filter((item) => item.kind === "unusual");

describe("unusualEffectOf", () => {
	test("every unusual plays the exported game effect of its own name", () => {
		expect(unusuals.length).toBeGreaterThan(0);
		for (const item of unusuals) {
			const id = unusualEffectOf(item);
			expect(LOST_EFFECTS.find(([effect]) => effect === id)?.[1]).toBe(
				item.name
			);
		}
	});

	test("lists only unusuals that are for sale", () => {
		expect(Object.keys(UNUSUAL_EFFECTS).sort()).toEqual(
			unusuals.map((item) => item.id).sort()
		);
	});

	test("the other pieces have none", () => {
		for (const item of WARDROBE.filter((piece) => piece.kind !== "unusual")) {
			expect(unusualEffectOf(item)).toBeUndefined();
		}
	});
});
