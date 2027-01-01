// An old stack (one row, several units) loses one unit when an item is sold,
// deleted or used, and the other units stay with their owner (#5051).
import { beforeEach, describe, expect, test } from "bun:test";

import { CUSTOM_PAINT_KEY } from "@hype/contracts/item-paint";
import { STRANGE_TOOLS } from "@hype/contracts/strange-tools";
import { InventoryItemModel, ItemHistoryModel, type mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import {
	credits,
	currentOwner,
	makeItem,
	settle,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { deleteItem, type Owner, sellItem } from "./items";
import { applyPaint } from "./paint";
import { endSpareCopy } from "./spare-copy";
import { makeStrange } from "./strange";

setupInventoryDatabase();

type ObjectId = mongoose.Types.ObjectId;

let owner: Owner;
beforeEach(() => {
	owner = currentOwner();
});

const give = async (itemId: ObjectId, fields: Record<string, unknown> = {}) =>
	String(
		(
			await InventoryItemModel.create({
				itemId,
				steamId: owner.steamId,
				userId: owner.userId,
				...fields,
			})
		)._id
	);

const unitsOf = async (id: string) =>
	(await InventoryItemModel.findById(id).lean())?.quantity ?? 0;

const useOne = (itemId: ObjectId, traded: string[] = []) =>
	withTransaction((session) =>
		endSpareCopy(
			owner.userId,
			itemId,
			new Set(traded),
			{ event: "used", via: "in-game" },
			session
		)
	);

describe("an old stack", () => {
	test("is sold one unit at a time, each at the full price", async () => {
		const item = await makeItem({ price: 1000 });
		const id = await give(item._id, { quantity: 3 });
		await sellItem(owner, id);
		expect(await unitsOf(id)).toBe(2);
		expect(await credits()).toBe(600);
		await sellItem(owner, id);
		await sellItem(owner, id);
		expect(await InventoryItemModel.countDocuments()).toBe(0);
		expect(await credits()).toBe(1800);
		await expect(sellItem(owner, id)).rejects.toThrow();
		const ends = await ItemHistoryModel.find({
			event: "destroyed",
			itemId: item._id,
		}).lean();
		// Every unit has its own end, under its own serial (#6581).
		expect(ends).toHaveLength(3);
		expect(new Set(ends.map((end) => end.serial)).size).toBe(3);
	});

	test("sold several times at once never pays for more than it holds", async () => {
		const item = await makeItem({ price: 1000 });
		const id = await give(item._id, { quantity: 2 });
		const results = await settle(
			Array.from({ length: 5 }, () => sellItem(owner, id))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
		expect(await credits()).toBe(1200);
		expect(await InventoryItemModel.countDocuments()).toBe(0);
	});

	test("loses one unit when it is deleted, and none as a favourite", async () => {
		const item = await makeItem({ price: 1000 });
		const id = await give(item._id, { quantity: 3 });
		await deleteItem(owner, id);
		expect(await unitsOf(id)).toBe(2);
		await InventoryItemModel.updateOne({ _id: id }, { favourite: true });
		await expect(deleteItem(owner, id)).rejects.toMatchObject({
			code: "FAVOURITE",
		});
		expect(await unitsOf(id)).toBe(2);
	});

	test("loses one unit when it is used in game, before a favourite", async () => {
		const item = await makeItem({ price: 1000 });
		const itemId = item._id;
		const loved = await give(itemId, { favourite: true });
		const stack = await give(itemId, { quantity: 2 });
		expect((await useOne(itemId))?.quantity).toBe(1);
		expect(await unitsOf(stack)).toBe(1);
		await InventoryItemModel.updateOne({ _id: stack }, { quantity: 2 });
		// Also while it is in a trade offer.
		await useOne(itemId, [stack]);
		expect(await unitsOf(stack)).toBe(1);
		await useOne(itemId);
		expect(await unitsOf(stack)).toBe(0);
		expect(await unitsOf(loved)).toBe(1);
		await useOne(itemId);
		expect(await InventoryItemModel.countDocuments()).toBe(0);
		expect(await useOne(itemId)).toBeNull();
	});

	test("is not marked as a whole by one tool, which is not spent", async () => {
		const title = await makeItem({ type: "Player Title" });
		const can = await makeItem({
			function: CUSTOM_PAINT_KEY,
			type: "Paint Can",
		});
		const strangifier = await makeItem({ ...STRANGE_TOOLS.strangifier });
		const stack = await give(title._id, { quantity: 3 });
		const single = await give(title._id);
		const canId = await give(can._id);
		const toolId = await give(strangifier._id);
		const paint = (itemId: string) =>
			applyPaint({ ...owner, canId, itemId, spec: "FF69B4" });

		await expect(paint(stack)).rejects.toMatchObject({ code: "ITEM_STACK" });
		await expect(
			makeStrange({ ...owner, itemId: stack, toolId })
		).rejects.toMatchObject({ code: "ITEM_STACK" });
		const row = await InventoryItemModel.findById(stack).lean();
		expect(row?.quantity).toBe(3);
		expect(row?.paint ?? null).toBeNull();
		expect(row?.strange ?? null).toBeNull();
		expect(await unitsOf(canId)).toBe(1);
		expect(await unitsOf(toolId)).toBe(1);

		// A single copy of the same title still takes the paint.
		expect((await paint(single)).paint?.spec).toBe("FF69B4");
		expect(await unitsOf(canId)).toBe(0);
	});
});
