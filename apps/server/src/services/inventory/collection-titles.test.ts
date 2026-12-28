// Titles the site hands out and the collection book (#1427): no such title can
// be slotted, whatever gives it, and the book neither offers nor counts one.
import { describe, expect, test } from "bun:test";
import {
	FIXED_TITLE_KEYS,
	TITLE_KEY_FAMILIES,
	titleKeyFamily,
} from "@hype/contracts/title-keys";
import {
	CollectionSlotModel,
	InventoryItemModel,
	StoreItemModel,
} from "@hype/db";

import { ensureGrant, ensureTitleDefinition } from "../titles/grants";
import { invalidateStoreCatalog } from "./catalog-cache";
import { slotIntoCollection } from "./collection";
import { availableForCollection, collectionBook } from "./collection-book";
import { collectionSetCounts } from "./collection-sections";
import {
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Oid,
	type Player,
	setupHistoryDb,
} from "./history-test-helpers";

setupHistoryDb();

/** Every listed key, and one of each family whose keys are built. */
const KEYS = [
	...FIXED_TITLE_KEYS,
	"donor.3",
	"season.2026-s1.top1",
	"leaderboard.region.eu",
	"leaderboard.daily.most-kills",
	"community.map-designer",
	"rebirth.10",
	"prestige.1",
];

const define = (key: string) =>
	ensureTitleDefinition({ color: "e7b53b", key, text: `Test ${key}` });

/** `player` is given the title of `key`; returns their copy. */
async function hold(player: Player, key: string) {
	const def = await define(key);
	await ensureGrant({
		actorId: player.userId,
		key,
		source: "staff",
		userId: player.userId,
	});
	const row = await copyOf(player, def._id);
	if (!row) {
		throw new Error(`no copy of ${key}`);
	}
	return { id: String(row._id), itemId: def._id };
}

const copyOf = (player: Player, itemId: Oid) =>
	InventoryItemModel.findOne({ itemId, userId: player.userId }).lean();

describe("titles the site hands out", () => {
	test("the keys below cover every source", () => {
		const families = new Set<string | null>(KEYS.map(titleKeyFamily));
		expect(families).toEqual(new Set<string | null>(TITLE_KEY_FAMILIES));
	});

	test.each(KEYS)("%s cannot be slotted and is not offered", async (key) => {
		const player = await makePlayer("holder");
		const held = await hold(player, key);
		await expect(slotIntoCollection(player, held.id)).rejects.toMatchObject({
			code: "TITLE_NOT_COLLECTABLE",
			status: 409,
		});
		expect(await copyOf(player, held.itemId)).not.toBeNull();
		expect(await CollectionSlotModel.countDocuments({})).toBe(0);
		const offered = await availableForCollection(player.userId, held.itemId);
		expect(offered).toEqual([]);
	});

	test("a title the site does not hand out can still be slotted", async () => {
		const player = await makePlayer("winner");
		const trophy = await makeStoreItem({
			name: "Title: Trophy",
			type: "Player Title",
		});
		const copy = await giveCopy(player, trophy._id);
		await InventoryItemModel.updateOne(
			{ _id: copy.id },
			{ $set: { level: 42, unusual: 13 } }
		);
		const offered = await availableForCollection(player.userId, trophy._id);
		// With what the copy itself has (#1621).
		expect(offered).toMatchObject([
			{ id: copy.id, level: 42, unusual: { id: 13 } },
		]);
		await slotIntoCollection(player, copy.id);
		expect(
			await CollectionSlotModel.countDocuments({ userId: player.userId })
		).toBe(1);
	});

	test("the book's totals leave them out, even where a section would take one", async () => {
		const player = await makePlayer("reader");
		await makeStoreItem({ name: "Emote: Wave", type: "Emote" });
		const def = await define("plus");
		await StoreItemModel.updateOne(
			{ _id: def._id },
			{ $set: { price: 100, type: "Emote" } }
		);
		await CollectionSlotModel.create({
			itemId: def._id,
			steamId: player.steamId,
			userId: player.userId,
		});
		invalidateStoreCatalog();
		const book = await collectionBook(player.userId, "book", true);
		expect(book).toMatchObject({ count: 0, percent: 0, total: 1 });
		const { sets } = await collectionSetCounts(player.userId);
		expect(sets.reduce((n, s) => n + s.total, 0)).toBe(1);
		expect(sets.reduce((n, s) => n + s.owned, 0)).toBe(0);
	});
});
