// Medals and the collection book (#1478): slotting an item uses it up and
// pays XP by rarity, so a medal can never be slotted, and the book neither
// offers nor counts one.
import { describe, expect, test } from "bun:test";
import { MEDAL_ITEM_TYPE } from "@hype/contracts/medal-items";
import {
	CollectionSlotModel,
	InventoryItemModel,
	ProfileModel,
} from "@hype/db";

import { invalidateStoreCatalog } from "./catalog-cache";
import { slotIntoCollection } from "./collection";
import { availableForCollection, collectionBook } from "./collection-book";
import { collectionSetCounts, inCollectionBook } from "./collection-sections";
import {
	giveCopy,
	makePlayer,
	makeStoreItem,
	setupHistoryDb,
} from "./history-test-helpers";

setupHistoryDb();

const makeMedal = () =>
	makeStoreItem({
		function: "medal:legacy-1",
		name: "Titan 1 medal",
		price: 0,
		quality: "Mythic",
		type: MEDAL_ITEM_TYPE,
	});

describe("medals and the collection book", () => {
	test("a medal cannot be slotted: its owner keeps it and gets no XP", async () => {
		const player = await makePlayer("holder");
		const medal = await makeMedal();
		const copy = await giveCopy(player, medal._id);
		const score = async () =>
			(await ProfileModel.findOne({ userId: player.userId }).lean())?.score;
		const before = await score();
		await expect(slotIntoCollection(player, copy.id)).rejects.toMatchObject({
			code: "MEDAL_NOT_COLLECTABLE",
			status: 409,
		});
		expect(await score()).toEqual(before);
		expect(
			await InventoryItemModel.countDocuments({ userId: player.userId })
		).toBe(1);
		expect(await CollectionSlotModel.countDocuments({})).toBe(0);
		expect(await availableForCollection(player.userId, medal._id)).toEqual([]);
	});

	test("the book and the collector level leave medals out", async () => {
		const player = await makePlayer("reader");
		await makeStoreItem({ name: "Emote: Wave", type: "Emote" });
		const medal = await makeMedal();
		await giveCopy(player, medal._id);
		expect(inCollectionBook({ name: medal.name, type: medal.type })).toBe(
			false
		);
		invalidateStoreCatalog();
		const book = await collectionBook(player.userId, "book", true);
		expect(book).toMatchObject({ count: 0, total: 1 });
		const { sets } = await collectionSetCounts(player.userId);
		expect(sets.reduce((n, s) => n + s.total, 0)).toBe(1);
		expect(sets.reduce((n, s) => n + s.owned, 0)).toBe(0);
	});
});
