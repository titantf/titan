// A kept weapon (#1348) is pictured with TF2's own icon of the weapon, as the
// class it belongs to has it; without item data it has no picture yet.
//
// Run: bun test src/services/game/items/weapon-picture.test.ts
import { describe, expect, test } from "bun:test";

import type { ClassItems } from "../../tf2/catalog/class-items";
import { keptWeaponPicture } from "./weapon-picture";

const MINIGUN = { classType: 6, defindex: 15 };
const ICON = "backpack/weapons/w_models/w_minigun";

const items: ClassItems = {
	effectName: () => Promise.resolve(undefined),
	item: (tfClass, defindex) =>
		Promise.resolve(
			tfClass === "heavy" && defindex === 15
				? { icon: ICON, name: "Minigun", slot: "primary" as const }
				: undefined
		),
};

describe("keptWeaponPicture", () => {
	test("is the weapon's icon for its class", async () => {
		const picture = await keptWeaponPicture(MINIGUN, items);
		expect(picture).toBe(`/assets/tf/icons/${ICON}.webp`);
	});

	test("is empty for a weapon the class does not have", async () => {
		const sniper = { ...MINIGUN, classType: 2 };
		expect(await keptWeaponPicture(sniper, items)).toBe("");
	});

	test("is empty, not an error, while the item data cannot be read", async () => {
		const broken: ClassItems = {
			effectName: () => Promise.resolve(undefined),
			item: () => Promise.reject(new Error("item data is down")),
		};
		expect(await keptWeaponPicture(MINIGUN, broken)).toBe("");
		expect(await keptWeaponPicture(MINIGUN, null)).toBe("");
	});
});
