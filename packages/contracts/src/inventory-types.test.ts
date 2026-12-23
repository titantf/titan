import { describe, expect, test } from "bun:test";

import { KEPT_WEAPON_ITEM_TYPE } from "../../game-contract/src/domains/items-weapons";
import { BOUNTY_HEAD_ITEM_TYPE } from "./bounty-head-item";
import { BUILDING_TITLE_ITEM_TYPE } from "./building-titles";
import { DEATH_RAGDOLL_ITEM_TYPE } from "./death-ragdolls";
import { INVENTORY_ITEM_TYPES } from "./inventory-types";
import { ITEM_TYPE_EXPLANATIONS } from "./item-schema";
import { itemFilterType, itemTypeName } from "./item-type-names";
import { MEDAL_ITEM_TYPE } from "./medal-items";
import { TITLE_ITEM_TYPE } from "./player-titles";
import { SHOP_ITEM_CATEGORIES } from "./shop-categories";
import { SITE_ITEM_TYPE } from "./site-items";

/** The types of the live catalogue on 23 Dec 2026 (`GET /api/items/catalog`). */
const LIVE_TYPES = [
	"Badge",
	"Battle Call",
	"Building Title",
	"Chat Bubble",
	"Chat Dye",
	"Chemistry Set",
	"Consumable",
	"Crafting Material",
	"Custom Weapon",
	"Dead Tag",
	"Death Card",
	"Death Cry",
	"Death Ragdoll",
	"Dispenser Theme",
	"Display",
	"Emote",
	"Gravestone Message",
	"Hud Title",
	"Join Message",
	"Join Team Message",
	"Leave Message",
	"Limited Name Tag",
	"Medal",
	"Medic Cry",
	"Miscellaneous",
	"Name Dye",
	"Name Tag",
	"Other",
	"Paint Can",
	"Passive",
	"Player Title",
	"Prefix Divider",
	"REM",
	"Site Look",
	"Spawn Music",
	"Spectator Tag",
	"Taunt Reaction",
	"Trading Card",
	"Trail",
	"Trash",
	"Ubercharge Reaction",
	"Upgrade Station Music",
	"Weapon",
];

/** The entries of `types` the inventory has no filter for. */
const missing = (types: readonly string[]) =>
	types.filter((type) => !INVENTORY_ITEM_TYPES.includes(itemFilterType(type)));

describe("every item type has an inventory filter (#1547)", () => {
	test("the types of the live catalogue", () => {
		expect(missing(LIVE_TYPES)).toEqual([]);
	});

	test("everything the shop sells", () => {
		expect(missing(SHOP_ITEM_CATEGORIES)).toEqual([]);
	});

	test("every type with an explanation", () => {
		expect(missing(Object.keys(ITEM_TYPE_EXPLANATIONS))).toEqual([]);
	});

	test("the types with a name of their own in the code", () => {
		expect(
			missing([
				BOUNTY_HEAD_ITEM_TYPE,
				BUILDING_TITLE_ITEM_TYPE,
				DEATH_RAGDOLL_ITEM_TYPE,
				MEDAL_ITEM_TYPE,
				SITE_ITEM_TYPE,
				TITLE_ITEM_TYPE,
			])
		).toEqual([]);
	});

	test("a weapon kept from MvM is under Weapon (#1598)", () => {
		expect(itemFilterType(KEPT_WEAPON_ITEM_TYPE)).toBe("Weapon");
		expect(missing([KEPT_WEAPON_ITEM_TYPE])).toEqual([]);
	});

	test("each type once, and no two filters read the same", () => {
		const names = INVENTORY_ITEM_TYPES.map((type) =>
			itemTypeName(type).toLowerCase()
		);
		expect(new Set(names).size).toBe(names.length);
	});

	test("medals sit beside badges, and are not for sale", () => {
		const badge = INVENTORY_ITEM_TYPES.indexOf("Badge");
		expect(INVENTORY_ITEM_TYPES[badge + 1]).toBe(MEDAL_ITEM_TYPE);
		expect(SHOP_ITEM_CATEGORIES as readonly string[]).not.toContain(
			MEDAL_ITEM_TYPE
		);
	});
});
