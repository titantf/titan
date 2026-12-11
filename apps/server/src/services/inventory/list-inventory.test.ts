// listInventory joins the catalog in memory and reads only the copies on the
// requested page. This suite pins it to the previous `$lookup` + `$sort`
// pipeline (kept below as the reference) for every order, mode, filter and
// page, and checks with the profiler that a page does not read the backpack.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { InventoryItemModel, mongoose, StoreItemModel } from "@hype/db";
import { testDatabaseUrl } from "../../testing/db";
import { namespaceOf, profileOps } from "../../testing/profiler";
import type { StoreItemLike } from "./catalog";
import { toItemDefView } from "./catalog";
import { invalidateStoreCatalog } from "./catalog-cache";
import type { ListInventoryInput } from "./queries";
import { listInventory, RARITY_HIGH_FIRST } from "./queries";
import type { SortDir } from "./sort";
import { sortSpec } from "./sort";

const DB_URL =
	process.env.INVENTORY_TEST_DATABASE_URL ?? testDatabaseUrl("inventory_list");

const owner = new mongoose.Types.ObjectId();
const other = new mongoose.Types.ObjectId();

/* ------------------------- reference (previous) -------------------------- */

function sortStage(order: number): Record<string, SortDir> {
	const primary: Record<number, [string, SortDir][]> = {
		1: [["item.name", 1]],
		2: [["item.name", -1]],
		3: [["_id", -1]],
		4: [["_id", 1]],
		5: [["item.price", -1]],
		6: [["item.price", 1]],
		7: [["rarity", 1]],
		8: [["rarity", -1]],
	};
	const pairs = primary[order] ?? primary[1] ?? [];
	if (order === 3 || order === 4) {
		return sortSpec(...pairs);
	}
	return sortSpec(...pairs, ["item.quality", 1], ["_id", -1]);
}

const escapeRegex = (value: string) =>
	value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

async function reference(
	userId: mongoose.Types.ObjectId,
	input: ListInventoryInput
) {
	const match: Record<string, unknown> = { userId };
	const sellOrDelete = input.mode === "sell" || input.mode === "delete";
	if (sellOrDelete) {
		match.favourite = false;
	}
	const itemMatch: Record<string, unknown> = {};
	if (input.category && input.category !== "Any") {
		itemMatch["item.type"] = input.category;
	}
	if (sellOrDelete) {
		itemMatch["item.price"] = { $gt: 0 };
	}
	const search = input.search?.trim();
	if (search) {
		itemMatch.$or = [
			{ "item.searchName": { $regex: escapeRegex(search.toUpperCase()) } },
			{ "item.name": { $options: "i", $regex: escapeRegex(search) } },
		];
	}
	const pipeline: Record<string, unknown>[] = [
		{ $match: match },
		{
			$lookup: {
				as: "item",
				foreignField: "_id",
				from: StoreItemModel.collection.name,
				localField: "itemId",
			},
		},
		{ $unwind: "$item" },
	];
	if (Object.keys(itemMatch).length) {
		pipeline.push({ $match: itemMatch });
	}
	if (input.mode === "group") {
		pipeline.push(
			{ $sort: { _id: 1 } },
			{
				$group: {
					_id: "$itemId",
					count: { $sum: 1 },
					favourite: { $max: "$favourite" },
					firstId: { $first: "$_id" },
					item: { $first: "$item" },
				},
			},
			{ $set: { _id: "$firstId" } }
		);
	} else {
		pipeline.push({ $set: { count: 1 } });
	}
	pipeline.push(
		{
			$set: { rarity: { $indexOfArray: [RARITY_HIGH_FIRST, "$item.quality"] } },
		},
		{ $sort: sortStage(input.order) },
		{
			$facet: {
				items: [
					{ $skip: (input.page - 1) * input.limit },
					{ $limit: input.limit },
				],
				total: [{ $count: "n" }],
			},
		}
	);
	const [result] = await InventoryItemModel.aggregate<{
		items: {
			_id: unknown;
			count: number;
			favourite: boolean;
			item: StoreItemLike;
		}[];
		total: { n: number }[];
	}>(pipeline as never);
	const total = result?.total[0]?.n ?? 0;
	return {
		items: (result?.items ?? []).map((row) => ({
			...toItemDefView(row.item),
			count: row.count,
			favourite: Boolean(row.favourite),
			id: String(row._id),
		})),
		limit: input.limit,
		page: input.page,
		pages: Math.max(1, Math.ceil(total / input.limit)),
		total,
	};
}

/* --------------------------------- data ---------------------------------- */

// Deliberate ties: equal names, equal prices, equal qualities across items.
const DEFS = [
	{ name: "Alpha Trail", price: 500, quality: "Rare", type: "Trail" },
	{ name: "Alpha Trail", price: 500, quality: "Common", type: "Trail" },
	{ name: "Beta Tag", price: 0, quality: "Common", type: "Tag" },
	{ name: "beta tag", price: 250, quality: "Mythic", type: "Tag" },
	{ name: "Gamma Chest", price: 250, quality: "Rare", type: "Chest" },
	{ name: "Delta Emote", price: 500, quality: "Rare", type: "Emote" },
	{ name: "Zeta", price: 1000, quality: "Unknown", type: "Emote" },
	{ name: "Eta", price: 1000, quality: "Unknown", type: "Emote" },
	{ name: "Theta", price: 75, quality: "Titanium", type: "Trail" },
	{ name: "Iota", price: 75, quality: "Exotic", type: "Tag" },
];
const COPIES = [9, 4, 1, 6, 3, 1, 2, 5, 7, 1];

beforeAll(async () => {
	await mongoose.connect(DB_URL, { autoIndex: true });
	await Promise.all(
		[StoreItemModel, InventoryItemModel].map((m) =>
			m.createCollection().then(() => m.syncIndexes())
		)
	);
	const items = await StoreItemModel.create(DEFS);
	let n = 0;
	const rows: Record<string, unknown>[] = [];
	// Interleave grants so copies of one item are not contiguous by _id.
	for (let round = 0; round < 10; round += 1) {
		for (const [i, item] of items.entries()) {
			if (round < (COPIES[i] ?? 0)) {
				n += 1;
				rows.push({
					_id: new mongoose.Types.ObjectId(),
					favourite: n % 4 === 0,
					itemId: item._id,
					userId: owner,
				});
			}
		}
	}
	// A copy whose definition is gone, and another owner's copies.
	rows.push({ itemId: new mongoose.Types.ObjectId(), userId: owner });
	rows.push({ itemId: items[0]?._id, userId: other });
	await InventoryItemModel.insertMany(rows);
	invalidateStoreCatalog();
}, 60_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("listInventory matches the previous $lookup pipeline", () => {
	const modes = ["inspect", "group", "sell"] as const;
	const filters: Pick<ListInventoryInput, "category" | "search">[] = [
		{},
		{ category: "Trail" },
		{ category: "Any", search: "tag" },
		{ search: "RARE ALPHA" },
		{ search: "nothing" },
	];
	for (const mode of modes) {
		for (const filter of filters) {
			test(`${mode} ${JSON.stringify(filter)}`, async () => {
				for (let order = 1; order <= 8; order += 1) {
					for (const limit of [4, 7, 100]) {
						for (let page = 1; page <= 13; page += 1) {
							const input = { ...filter, limit, mode, order, page };
							// biome-ignore lint/performance/noAwaitInLoops: sequential comparisons keep failures readable
							const [actual, expected] = await Promise.all([
								listInventory(owner, input),
								reference(owner, input),
							]);
							expect({ input, ...actual }).toEqual({ input, ...expected });
							if (page > expected.pages) {
								break;
							}
						}
					}
				}
			}, 60_000);
		}
	}
});

describe("listInventory reads only the requested page", () => {
	test("documents examined stay bounded by the page size", async () => {
		const big = new mongoose.Types.ObjectId();
		const [item] = await StoreItemModel.create([
			{ name: "Bulk", price: 10, quality: "Common", type: "Trail" },
		]);
		await InventoryItemModel.insertMany(
			Array.from({ length: 3000 }, () => ({ itemId: item?._id, userId: big }))
		);
		const { ops } = await profileOps(
			async () => {
				for (const mode of ["inspect", "group"] as const) {
					for (const order of [1, 3, 5, 8]) {
						// biome-ignore lint/performance/noAwaitInLoops: profiled one at a time
						const page = await listInventory(big, {
							limit: 50,
							mode,
							order,
							page: 20,
						});
						expect(page.total).toBe(mode === "group" ? 1 : 3000);
					}
				}
			},
			{ ns: namespaceOf("store_inventory") }
		);
		expect(ops.length).toBeGreaterThan(0);
		for (const op of ops) {
			// The per-definition count is answered from the index; copies are
			// read for the page only (skip walks index keys, not documents).
			expect(op.docsExamined ?? 0).toBeLessThanOrEqual(50);
			expect(JSON.stringify(op.command ?? {})).not.toContain("$lookup");
		}
	}, 60_000);
});
