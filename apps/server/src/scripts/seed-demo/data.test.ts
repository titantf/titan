// The demo catalogue carries every legacy item id a business rule keys on, so a
// fresh `db:seed:demo` can exercise level-up chests, the birthday box, mystery
// bundles, trading cards / craft_set, voting and the community challenge.
import { describe, expect, test } from "bun:test";

import {
	COMMUNITY_CHALLENGE_REWARD_ITEM_LEGACY_ID,
	VOTING_TICKET_LEGACY_ITEM_ID,
} from "@hype/db";

import {
	BIRTHDAY_MYSTERY_BOX_ID,
	CHEST_ITEM_IDS,
} from "../../services/game/economy/levelup";
import { CARD_SERIES, MYSTERY_BUNDLE } from "../../services/inventory/catalog";
import { DEMO_ITEMS } from "./catalogue";

const byLegacyId = new Map(
	DEMO_ITEMS.filter((i) => i.legacyId !== undefined).map((i) => [
		i.legacyId as number,
		i,
	])
);

describe("demo catalogue legacy ids", () => {
	test("legacy ids and names are unique", () => {
		const ids = DEMO_ITEMS.flatMap((i) =>
			i.legacyId === undefined ? [] : [i.legacyId]
		);
		expect(new Set(ids).size).toBe(ids.length);
		const names = DEMO_ITEMS.map((i) => i.name);
		expect(new Set(names).size).toBe(names.length);
	});

	test("every level-up chest exists with its rarity and opens as a chest", () => {
		for (const [rarity, id] of Object.entries(CHEST_ITEM_IDS)) {
			const item = byLegacyId.get(id);
			expect(item, `chest ${id}`).toBeDefined();
			expect(item?.quality).toBe(rarity);
			expect(item?.function).toBe("Chest");
		}
		expect(CHEST_ITEM_IDS.Legendary).toBe(
			COMMUNITY_CHALLENGE_REWARD_ITEM_LEGACY_ID
		);
	});

	test("birthday box, mystery bundle contents, voting ticket", () => {
		expect(byLegacyId.get(BIRTHDAY_MYSTERY_BOX_ID)).toBeDefined();
		for (const [id] of MYSTERY_BUNDLE) {
			expect(byLegacyId.get(id), `bundle item ${id}`).toBeDefined();
		}
		expect(DEMO_ITEMS.some((i) => i.function === "Item_Mystery")).toBe(true);
		expect(byLegacyId.get(VOTING_TICKET_LEGACY_ITEM_ID)).toBeDefined();
	});

	test("every trading card series is complete", () => {
		for (const series of CARD_SERIES) {
			for (const [lo, hi] of series.set.ranges ?? []) {
				for (let id = lo; id <= hi; id += 1) {
					expect(byLegacyId.get(id), `card ${id}`).toBeDefined();
				}
			}
			for (const id of series.set.ids ?? []) {
				expect(byLegacyId.get(id), `card ${id}`).toBeDefined();
			}
		}
	});
});
