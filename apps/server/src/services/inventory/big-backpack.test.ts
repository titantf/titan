/// <reference types="bun" />

/**
 * Lists of a player with very many copies read the copies they show, not the
 * whole backpack: the trade list, the loadout pickers, the bundle picker, quick
 * sell, the casino picker and a net worth. Each case counts the documents
 * MongoDB read, and compares the answer with what the backpack holds.
 */
import { expect, setDefaultTimeout, test } from "bun:test";
import { MEDAL_ITEM_TYPE } from "@hype/contracts/medal-items";
import { InventoryItemModel, mongoose, ProfileModel } from "@hype/db";

import { runPromise } from "../../lib/effect/runtime";
import { namespaceOf, profileReads } from "../../testing/profiler";
import { stakeablePage } from "../casino/stake-list";
import { clearReadCaches, netWorth } from "../game/economy/reads";
import { tradeInventoryEffect } from "../market/trade-partner";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { loadoutOptions } from "./loadout-options";
import { listInventory } from "./queries";
import { boxableRows } from "./stakeable";

setDefaultTimeout(120_000);
setupInventoryDatabase();

/** MongoDB may leave a read out of its profile: a miss is measured again. */
const MEASURE_AGAIN = { retry: 2 };
/** The most items a trade list sends (../market/trade-partner.ts). */
const LIST_LIMIT = 5000;
/** The first batch of a read can be counted again with the rest of it. */
const FIRST_BATCH = 101;

type Fields = Record<string, unknown>;

/** `count` copies of an item, straight in: a backpack this big is slow to grant. */
async function give(itemId: unknown, count: number, fields: Fields = {}) {
	const { steamId, userId } = currentOwner();
	const at = new Date();
	const rows = Array.from({ length: count }, () => ({
		_id: new mongoose.Types.ObjectId(),
		createdAt: at,
		favourite: false,
		itemId,
		quantity: 1,
		steamId,
		updatedAt: at,
		userId,
		...fields,
	}));
	await InventoryItemModel.collection.insertMany(rows);
	return rows.map((row) => String(row._id));
}

/** The inventory documents `fn` reads, all its reads together. */
async function docsRead(fn: () => Promise<unknown>): Promise<number> {
	const { ops } = await profileReads(fn, {
		ns: namespaceOf("store_inventory"),
	});
	expect(ops.length).toBeGreaterThan(0);
	return ops.reduce((sum, op) => sum + (op.docsExamined ?? 0), 0);
}

test(
	"a trade list longer than it may be reads only the copies it sends",
	async () => {
		const owner = currentOwner().userId;
		const giver = new mongoose.Types.ObjectId();
		const at = new Date();
		// Every name has the word of a present's name, so the search for it finds
		// everything. A search reads all copies: it is the answer to compare with.
		const hat = await makeItem({ name: "Wrapped Hat" });
		const cap = await makeItem({ name: "Wrapped Cap" });
		const rare = await makeItem({ name: "Wrapped Rarity" });
		const medal = await makeItem({
			name: "Wrapped Medal",
			type: MEDAL_ITEM_TYPE,
		});
		await give(rare._id, 1);
		await give(hat._id, 40, { favourite: true });
		await give(hat._id, 5200);
		await give(cap._id, 700);
		await give(cap._id, 30, { wrap: { at, by: giver } });
		await give(cap._id, 20, { wrap: { at, by: owner } });
		await give(cap._id, 5, { weapon: { brokenAt: at, classType: 1 } });
		await give(medal._id, 10);
		await give(new mongoose.Types.ObjectId(), 10);

		const list = (search?: string, viewer: typeof owner = owner) =>
			runPromise(tradeInventoryEffect(owner, search, viewer));
		for (const viewer of [owner, giver]) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer after the other
			const all = await list("wrapped", viewer);
			expect(all).toHaveLength(LIST_LIMIT);
			expect(await list(undefined, viewer)).toEqual(all);
		}

		const total = await InventoryItemModel.countDocuments({ userId: owner });
		const whole = await docsRead(() => list("wrapped"));
		expect(whole).toBeGreaterThanOrEqual(total);
		const docs = await docsRead(() => list());
		// The copies it sends, the presents and the broken weapons.
		expect(docs).toBeLessThanOrEqual(LIST_LIMIT + 55 + FIRST_BATCH);
	},
	MEASURE_AGAIN
);

test(
	"a trade list reads no levels for the medals it leaves out",
	async () => {
		const owner = currentOwner().userId;
		const hat = await makeItem({ name: "Hat" });
		const medal = await makeItem({
			function: "medal:career-10",
			name: "Medal",
			type: MEDAL_ITEM_TYPE,
		});
		const [kept] = await give(hat._id, 1);
		await give(medal._id, 1);

		const { ops, result } = await profileReads(() =>
			runPromise(tradeInventoryEffect(owner))
		);
		expect(result.map((entry) => entry.inventoryItemId)).toEqual([
			String(kept),
		]);
		// The levels of a player start at their profile (./style-levels.ts).
		const profiles = namespaceOf(ProfileModel.collection.name);
		expect(ops.filter(({ ns }) => ns === profiles)).toEqual([]);
	},
	MEASURE_AGAIN
);

test(
	"a loadout picker reads the copies it offers",
	async () => {
		const owner = currentOwner().userId;
		const other = await makeItem({ type: "Trail" });
		const tag = await makeItem({ name: "Name Tag: One", type: "Name Tag" });
		const gift = await makeItem({ name: "Name Tag: Two", type: "Name Tag" });
		await give(other._id, 600);
		await give(tag._id, 2);
		await give(tag._id, 1, { wrap: { at: new Date(), by: owner } });
		await give(gift._id, 1, { wrap: { at: new Date(), by: owner } });

		// An item the player has as a present only is not offered.
		const tiles = await loadoutOptions(owner, "Name Tag");
		expect(tiles.map((tile) => [tile.itemId, tile.count])).toEqual([
			[String(tag._id), 2],
		]);
		const docs = await docsRead(() => loadoutOptions(owner, "Name Tag"));
		expect(docs).toBeLessThanOrEqual(4);
	},
	MEASURE_AGAIN
);

test(
	"the bundle picker reads no copy twice to leave the presents out",
	async () => {
		const owner = currentOwner().userId;
		const item = await makeItem({ type: "Trail" });
		const plain = await give(item._id, 600);
		await give(item._id, 3, {
			wrap: { at: new Date(), by: new mongoose.Types.ObjectId() },
		});

		const rows = await boxableRows(owner);
		expect(rows.map((row) => String(row._id)).sort()).toEqual(plain.sort());
		const docs = await docsRead(() => boxableRows(owner));
		expect(docs).toBeLessThanOrEqual(603 + 3 + FIRST_BATCH);
	},
	MEASURE_AGAIN
);

test(
	"quick sell counts what the shop buys from an index",
	async () => {
		const owner = currentOwner().userId;
		const cheap = await makeItem({ price: 100, type: "Trail" });
		const dear = await makeItem({ price: 900, type: "Trail" });
		await give(cheap._id, 300);
		await give(dear._id, 100, { paidPrice: 500 });
		await give(dear._id, 100, { paidPrice: 0 });
		await give(dear._id, 100, { noResale: true });
		await give(dear._id, 10, { favourite: true });

		const page = () =>
			listInventory(
				owner,
				{ limit: 10, mode: "sell", order: 5, page: 1 },
				{ id: String(owner) }
			);
		const { items, total } = await page();
		expect(total).toBe(400);
		expect(items).toHaveLength(10);
		expect(items.every((item) => item.itemId === String(dear._id))).toBe(true);
		// Only the ten copies of the page: every count comes from the index.
		expect(await docsRead(page)).toBeLessThanOrEqual(10);
	},
	MEASURE_AGAIN
);

test(
	"the casino picker and a net worth count from an index",
	async () => {
		const { steamId, userId } = currentOwner();
		const cheap = await makeItem({ name: "A", price: 100, type: "Trail" });
		const dear = await makeItem({ name: "B", price: 900, type: "Trail" });
		await give(cheap._id, 10);
		await give(dear._id, 400);
		await give(dear._id, 5, { quantity: 3 });
		await give(dear._id, 5, { quantity: 0 });
		await give(dear._id, 100, { favourite: true });

		const page = () => stakeablePage(String(userId), { limit: 5 });
		const { items, total } = await page();
		expect(total).toBe(415);
		expect(items).toHaveLength(5);
		// The copies of the first item, and the five of the page once more.
		expect(await docsRead(page)).toBeLessThanOrEqual(15);

		const worth = () => {
			clearReadCaches();
			return netWorth(steamId);
		};
		expect((await worth())?.itemsCents).toBe(10 * 100 + 515 * 900);
		expect(await docsRead(worth)).toBe(0);
	},
	MEASURE_AGAIN
);
