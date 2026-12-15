import { describe, expect, test } from "bun:test";
import { WARDROBE, type WardrobeItemDto } from "@hype/contracts/wardrobe";

import { wardrobeModels, wardrobeTurn } from "./wardrobe-models";

const dto = (id: string): WardrobeItemDto => {
	const item = WARDROBE.find((i) => i.id === id);
	if (!item) {
		throw new Error(`no wardrobe item ${id}`);
	}
	return { ...item, clip: item.clip ?? null, hours: 1, priceCents: 600 };
};

describe("wardrobe 3D models", () => {
	test("every catalogue item has a live figure", () => {
		for (const item of WARDROBE) {
			expect(wardrobeModels(dto(item.id), "soldier", "red")).not.toBeNull();
		}
	});

	test("At Ease holds the idle loop while both hands hang loose", () => {
		const models = wardrobeModels(dto("stance-1"), "soldier", "red");
		expect(models?.clip).toBe("idle");
		// Measured on the posing Soldier: the hands hang at the hips from 0 to
		// 0.18 of the idle loop; from 0.19 the right hand comes up to the head.
		expect(models?.hold).toBeGreaterThanOrEqual(0);
		expect(models?.hold).toBeLessThan(0.18);
	});

	test("the figure opens facing the viewer and a taunt does not turn", () => {
		for (const item of WARDROBE) {
			expect(wardrobeTurn(dto(item.id))).toBe(
				item.kind === "taunt" ? "none" : "sway"
			);
		}
	});
});
