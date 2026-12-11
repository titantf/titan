import { describe, expect, test } from "bun:test";

import { ownOutfitOf } from "../src/outfit-of";

describe("ownOutfitOf", () => {
	test("keeps the class's cosmetics with team paint, style and the head effect", () => {
		const soldier = {
			head: {
				defindex: 378,
				effect: 13,
				paint: { blu: 0x58_85_a2, red: 0xb8_38_3b },
				quality: 5,
			},
			misc: { defindex: 30_085, quality: 6, style: 1 },
			primary: { defindex: 228, quality: 6 },
		};
		expect(ownOutfitOf(soldier, "blu")).toEqual({
			cosmetics: [
				{ defindex: 378, paint: 0x58_85_a2 },
				{ defindex: 30_085, style: 1 },
			],
			effect: 13,
		});
		expect(ownOutfitOf(soldier, "red")?.cosmetics[0]?.paint).toBe(0xb8_38_3b);
	});

	test("weapons alone, an empty loadout or none give the stock look", () => {
		expect(
			ownOutfitOf({ primary: { defindex: 45, quality: 6 } }, "red")
		).toBeNull();
		expect(ownOutfitOf({}, "red")).toBeNull();
		expect(ownOutfitOf(null, "red")).toBeNull();
		expect(ownOutfitOf(undefined, "blu")).toBeNull();
	});

	test("an effect only on a weapon counts for nothing over the head", () => {
		const pyro = {
			head: { defindex: 31_000, quality: 6 },
			melee: { defindex: 38, effect: 701, quality: 5 },
		};
		expect(ownOutfitOf(pyro, "red")).toEqual({
			cosmetics: [{ defindex: 31_000 }],
		});
	});
});
