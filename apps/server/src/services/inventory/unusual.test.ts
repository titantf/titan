// Unusual titles (#1449): the roll (titles only, listed effects only, about
// the shown chance), the copy a chest gives, and that the effect stays with
// the copy on the market.
import { describe, expect, test } from "bun:test";

import {
	BUILDING_TITLE_SLOT_ID,
	BUILDING_TITLE_SLOT_KEY,
} from "@hype/contracts/building-titles";
import { unusualEffect } from "@hype/contracts/unusual-effect-list";
import { UNUSUAL_TITLE_CHANCE_PCT } from "@hype/contracts/unusual-effects";
import {
	BANK_COPY_FIELDS,
	InventoryItemModel,
	ITEM_COPY_FIELDS,
	LoadoutSlotModel,
	ProfileModel,
} from "@hype/db";
import { loadLoadoutSection } from "../game/items/sections";
import { openChest } from "./chests";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { grantItems } from "./testing";
import { rollUnusual, unusualCopies } from "./unusual";

setupInventoryDatabase();

describe("rollUnusual", () => {
	test("never for another kind of item", () => {
		for (const type of ["Hud Title", "Name Tag", "Miscellaneous", null]) {
			for (let i = 0; i < 500; i += 1) {
				expect(rollUnusual({ type })).toBeUndefined();
			}
		}
	});

	test("titles and building titles, at the shown chance, from the list", () => {
		const rolls = 20_000;
		for (const type of ["Player Title", "Building Title"]) {
			let hits = 0;
			for (let i = 0; i < rolls; i += 1) {
				const id = rollUnusual({ type });
				if (id !== undefined) {
					hits += 1;
					expect(unusualEffect(id)).not.toBeNull();
				}
			}
			// About 6.5 standard deviations either side.
			const pct = (hits / rolls) * 100;
			expect(Math.abs(pct - UNUSUAL_TITLE_CHANCE_PCT)).toBeLessThan(1);
		}
	});
});

describe("an Unusual copy", () => {
	test("the chest's result and the copy it gives agree", async () => {
		const owner = currentOwner();
		// A pool of one title: every opening rolls it.
		const chest = await makeItem({ function: "Chest_Summer2017" });
		await makeItem({ legacyId: 1600, type: "Player Title" });
		const chests = await grantItems(owner, chest._id, 12);
		for (const id of chests) {
			// biome-ignore lint/performance/noAwaitInLoops: each open is its own transaction
			const opened = await openChest(owner, String(id));
			const copy = await InventoryItemModel.findById(opened.inventoryId).lean();
			expect(copy?.unusual ?? null).toBe(opened.unusual?.id ?? null);
		}
	});

	test("is carried by every move, and read for a trade", async () => {
		expect(ITEM_COPY_FIELDS).toContain("unusual");
		expect(BANK_COPY_FIELDS).toContain("unusual");
		const owner = currentOwner();
		const title = await makeItem({ type: "Player Title" });
		const [plain, unusual] = await grantItems(owner, title._id, 2);
		await InventoryItemModel.updateOne(
			{ _id: unusual },
			{ $set: { unusual: 13 } }
		);
		expect(await unusualCopies([plain, unusual])).toEqual(
			new Map([[String(unusual), 13]])
		);
		expect(await unusualCopies([])).toEqual(new Map());
	});

	test("gives the game its effect while worn", async () => {
		const owner = currentOwner();
		const title = await makeItem({ type: "Building Title" });
		const [, copy] = await grantItems(owner, title._id, 2);
		await LoadoutSlotModel.create({
			itemId: title._id,
			preset: 0,
			slot: BUILDING_TITLE_SLOT_ID,
			userId: owner.userId,
		});
		const worn = async () => {
			const section = await loadLoadoutSection({
				profile: await ProfileModel.findOne({ userId: owner.userId }).lean(),
				steamId: owner.steamId,
				userId: owner.userId,
			} as unknown as Parameters<typeof loadLoadoutSection>[0]);
			return section.slots[BUILDING_TITLE_SLOT_KEY];
		};
		expect(await worn()).not.toHaveProperty("unusual");
		await InventoryItemModel.updateOne(
			{ _id: copy },
			{ $set: { unusual: 13 } }
		);
		expect(await worn()).toMatchObject({ unusual: "hat superrare_burning1" });
	});
});
