// Which copy an item's page takes, for a player with a great many of one item:
// the answer is the same as for a small stack, and the stack is not read.
import { beforeEach, describe, expect, test } from "bun:test";
import { InventoryItemModel, mongoose, StoreItemModel } from "@hype/db";

import { profileReads } from "../../testing/profiler";
import { itemViewerState } from "../market/buy-order-views";
import { resolveStoreItem } from "../market/listings";
import { sellableCopyId } from "../market/sellable-copy";
import {
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Player,
	setupHistoryDb,
} from "./history-test-helpers";
import { equipItem } from "./loadout";
import { ownCopy } from "./own-copy";
import { plainCopiesFirst } from "./plain-copies";
import { unusualStacks } from "./unusual-stacks";
import { wornCopyIds } from "./worn-now";
import { wornStacks } from "./worn-stacks";

setupHistoryDb();

const TRAIL_SLOT = 16;
const STACK = 3000;
/** Far below the stack, above the 50 copies a list shows. */
const FEW = 150;

let dana: Player;
let itemId: mongoose.Types.ObjectId;
let first: string;

beforeEach(async () => {
	dana = await makePlayer("Dana");
	const item = await makeStoreItem({ name: "Party Trail", type: "Trail" });
	itemId = item._id;
	await StoreItemModel.updateOne(
		{ _id: itemId },
		{ $set: { isMarketable: true, isTradable: true } }
	);
	first = (await giveCopy(dana, itemId)).id;
});

/** Gives Dana `count` more copies; returns their ids, oldest first. */
async function stack(
	count: number,
	marks: Record<string, unknown> = {}
): Promise<string[]> {
	const rows = Array.from({ length: count }, () => ({
		_id: new mongoose.Types.ObjectId(),
		favourite: false,
		itemId,
		quantity: 1,
		steamId: dana.steamId,
		userId: dana.userId,
		...marks,
	}));
	await InventoryItemModel.collection.insertMany(rows);
	return rows.map(({ _id }) => String(_id));
}

/** The answer of `read` and how many documents the database went through. */
async function counted<T>(read: () => Promise<T>) {
	const { ops, result } = await profileReads(read);
	expect(ops.length).toBeGreaterThan(0);
	return {
		docs: ops.reduce((sum, op) => sum + (op.docsExamined ?? 0), 0),
		result,
	};
}

const viewOf = async () => {
	const view = await resolveStoreItem(String(itemId));
	if (!view) {
		throw new Error("no item view");
	}
	return view;
};

describe("a player with thousands of copies of one item", () => {
	test("the market page picks the oldest one that is not worn", async () => {
		await equipItem(dana, first, 0, TRAIL_SLOT);
		const [second] = await stack(STACK);
		const view = await viewOf();
		const { docs, result } = await counted(() =>
			itemViewerState(dana.userId, view)
		);
		expect(result.owned).toBe(50);
		expect(result.sellInventoryItemId).toBe(second ?? "");
		expect(docs).toBeLessThan(FEW);
	});

	test("what they wear is found without reading the stack", async () => {
		await equipItem(dana, first, 0, TRAIL_SLOT);
		await stack(STACK);
		const { docs, result } = await counted(() => wornCopyIds(dana.userId));
		expect([...result]).toEqual([first]);
		expect(docs).toBeLessThan(FEW);
		const stacks = await counted(() => wornStacks(dana.userId, 0, [itemId]));
		expect(stacks.result.map(({ slot }) => slot)).toEqual([TRAIL_SLOT]);
		expect(stacks.docs).toBeLessThan(FEW);
	});

	// For one Unusual copy the index by item is as good as the small one. MongoDB
	// keeps that choice, and goes on with it for the next player.
	test("nor after the same reads for a player with one copy (#5017)", async () => {
		await equipItem(dana, first, 0, TRAIL_SLOT);
		const copy = { _id: new mongoose.Types.ObjectId(first) };
		await InventoryItemModel.updateOne(copy, { $set: { unusual: 13 } });
		const reads = [
			() => wornCopyIds(dana.userId),
			() => wornStacks(dana.userId, 0, [itemId]),
			() => unusualStacks({ itemId, userId: dana.userId }, dana.userId),
			() => unusualStacks({ userId: dana.userId }, dana.userId),
		];
		for (const read of [...reads, ...reads, ...reads]) {
			// biome-ignore lint/performance/noAwaitInLoops: one read after the other
			await read();
		}
		await InventoryItemModel.updateOne(copy, { $unset: { unusual: 1 } });
		await stack(STACK);
		const docs: number[] = [];
		for (const read of reads) {
			// biome-ignore lint/performance/noAwaitInLoops: the profiler takes one read at a time
			docs.push((await counted<unknown>(read)).docs);
		}
		expect(docs.filter((count) => count >= FEW)).toEqual([]);
	});

	test("Sell and Open take the newest plain one", async () => {
		const newest = (await stack(STACK)).at(-1) ?? "";
		await stack(2, { unusual: 13 });
		await stack(2, { shiny: true });
		const def = await StoreItemModel.findById(itemId).lean();
		if (!def) {
			throw new Error("no item");
		}
		const sell = await counted(() => sellableCopyId(def, dana.userId));
		expect(sell.result).toBe(newest);
		expect(sell.docs).toBeLessThan(FEW);
		const open = await counted(() => ownCopy(def, dana.userId));
		expect(open.result?.id).toBe(newest);
		expect(open.docs).toBeLessThan(FEW);
	});
});

describe("the order of a player's copies", () => {
	const ids = async (limit: number, newest = false) =>
		(
			await plainCopiesFirst<{ _id: unknown }>(
				{ itemId, userId: dana.userId },
				{ shiny: 1 },
				{ limit, newest }
			)
		).map(({ _id }) => String(_id));

	test("plain, then Shiny, then Unusual, each by age", async () => {
		const [unusual] = await stack(1, { unusual: 13 });
		const [shiny] = await stack(1, { shiny: true });
		const [plain] = await stack(1);
		const all = [first, plain, shiny, unusual].map(String);
		expect(await ids(10)).toEqual(all);
		expect(await ids(3)).toEqual(all.slice(0, 3));
		expect(await ids(2)).toEqual(all.slice(0, 2));
		expect(await ids(1, true)).toEqual([String(plain)]);
		expect(await ids(3, true)).toEqual([plain, first, shiny].map(String));
	});

	test("Open takes an Unusual one before a favourite", async () => {
		await InventoryItemModel.updateOne(
			{ _id: first },
			{ $set: { favourite: true } }
		);
		const [unusual] = await stack(1, { unusual: 13 });
		const def = { _id: itemId, type: "Trail" };
		expect((await ownCopy(def, dana.userId))?.id).toBe(String(unusual));
		await InventoryItemModel.updateOne(
			{ _id: unusual },
			{ $set: { favourite: true } }
		);
		expect((await ownCopy(def, dana.userId))?.id).toBe(first);
		expect((await ownCopy(def, dana.userId, String(unusual)))?.id).toBe(
			String(unusual)
		);
	});
});
