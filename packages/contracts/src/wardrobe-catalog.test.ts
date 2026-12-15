import { describe, expect, test } from "bun:test";

import {
	CREDIT_CENTS_PER_HOUR,
	findWardrobeItem,
	formatPlay,
	priceCents,
	progressToward,
	WARDROBE,
} from "./wardrobe-catalog";

describe("wardrobe catalogue", () => {
	test("ids, kinds and prices are the agreed ladder (6 credits an hour)", () => {
		expect(CREDIT_CENTS_PER_HOUR).toBe(600);
		expect(WARDROBE.map((i) => [i.id, i.kind, priceCents(i)])).toEqual([
			["stance-1", "stance", 1800],
			["stance-2", "stance", 1800],
			["stance-3", "stance", 1800],
			["stance-4", "stance", 1800],
			["stance-5", "stance", 1800],
			["stance-6", "stance", 1800],
			["stance-7", "stance", 1800],
			["stance-8", "stance", 1800],
			["taunt-kazotsky", "taunt", 6000],
			["avatar-laugh", "avatar", 15_000],
			["unusual-burning-flames", "unusual", 36_000],
			["unusual-circling-heart", "unusual", 36_000],
			["unusual-blizzardy-storm", "unusual", 36_000],
		]);
	});

	test("ids are unique and found by id", () => {
		expect(new Set(WARDROBE.map((i) => i.id)).size).toBe(WARDROBE.length);
		expect(findWardrobeItem("taunt-kazotsky")?.name).toBe("Kazotsky Kick");
		expect(findWardrobeItem("nope")).toBeUndefined();
	});

	test("formatPlay and progressToward", () => {
		expect(formatPlay(3)).toBe("3 h");
		expect(formatPlay(0.75)).toBe("45 m");
		expect(formatPlay(6 + 40 / 60)).toBe("6 h 40 m");
		expect(formatPlay(1250 + 5 / 60)).toBe("1,250 h 5 m");
		expect(formatPlay(162_781_000)).toBe("162.7M h");
		const stance = { kind: "stance" as const };
		expect(progressToward(stance, 900)).toEqual({
			hoursLeft: 1.5,
			percent: 50,
			ready: false,
		});
		expect(progressToward(stance, 5000).ready).toBe(true);
	});
});
