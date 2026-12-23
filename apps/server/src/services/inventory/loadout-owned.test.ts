/// <reference types="bun" />

/** The shop's Equip buttons (#1498): what a player can put on, and where it is. */
import { describe, expect, test } from "bun:test";
import { siteItemFunction } from "@hype/contracts/site-items";
import { InventoryItemModel } from "@hype/db";

import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { equipItem } from "./loadout";
import { equipSlotIds, ownedWearables } from "./loadout-owned";
import { grantItems } from "./testing";

setupInventoryDatabase();

describe("equip slots of an item", () => {
	test("one-slot, eight-slot and unwearable types", () => {
		expect(equipSlotIds({ type: "Trail" })).toEqual([16]);
		expect(equipSlotIds({ type: "Chat Bubble" })).toHaveLength(8);
		expect(equipSlotIds({ type: "Miscellaneous" })).toEqual([]);
	});

	test("a collectable consumable is never equipped", () => {
		expect(equipSlotIds({ quality: "Rare", type: "Consumable" })).toHaveLength(
			8
		);
		expect(equipSlotIds({ quality: "Holy", type: "Consumable" })).toEqual([]);
	});
});

describe("owned items with an Equip button", () => {
	test("one entry per item, with every slot it is worn in", async () => {
		const owner = currentOwner();
		const emote = await makeItem({ type: "Emote" });
		const chest = await makeItem({ type: "Miscellaneous" });
		const [copy] = await grantItems(owner, emote._id, 2);
		await grantItems(owner, chest._id);
		await equipItem(owner, String(copy), 0, 19);
		await equipItem(owner, String(copy), 2, 2);

		const owned = await ownedWearables(owner.userId);
		expect(owned).toHaveLength(1);
		expect(owned[0]).toMatchObject({
			id: String(copy),
			itemId: String(emote._id),
			worn: [
				{ label: "Emote 3", preset: 0, slot: 19 },
				{ label: "Emote 1", preset: 2, slot: 2 },
			],
		});
		expect(owned[0]?.slots).toContain(33);
	});

	test("a wrapped present is not offered, its plain copy is", async () => {
		const owner = currentOwner();
		const trail = await makeItem({ type: "Trail" });
		const [wrapped, plain] = await grantItems(owner, trail._id, 2);
		await InventoryItemModel.updateOne(
			{ _id: wrapped },
			{ $set: { wrap: { at: new Date(), by: owner.userId } } }
		);
		const owned = await ownedWearables(owner.userId);
		expect(owned.map((o) => o.id)).toEqual([String(plain)]);
	});

	test("a Flair look has no loadout slot, a Wardrobe piece no Equip", async () => {
		const owner = currentOwner();
		const hat = await makeItem({
			function: siteItemFunction({ id: "hat-party", source: "flair" }),
			type: "Site Look",
		});
		const piece = await makeItem({
			function: siteItemFunction({ id: "taunt-kazotsky", source: "wardrobe" }),
			type: "Site Look",
		});
		await grantItems(owner, hat._id);
		await grantItems(owner, piece._id);
		const owned = await ownedWearables(owner.userId);
		expect(owned.map((o) => [o.itemId, o.slots])).toEqual([
			[String(hat._id), []],
		]);
	});
});
