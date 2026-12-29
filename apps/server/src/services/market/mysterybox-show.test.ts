// Bundles from before their items were in view: each seller is asked once, and
// a wrapped present never goes in. Requires the local replica set.
import { describe, expect, test } from "bun:test";
import {
	BankItemModel,
	InventoryItemModel,
	MysteryboxItemModel,
	MysteryboxModel,
	NotificationModel,
} from "@hype/db";
import mongoose from "mongoose";

import {
	giveStakeItems,
	makeItem,
	makeTrader,
	setupMarketDatabase,
} from "./market.fixtures";
import { askPausedSellers, showContents } from "./mysterybox-show";
import { createMysterybox, stakeItemsForBox } from "./mysteryboxes";

setupMarketDatabase();

const WRAP = {
	at: new Date("2026-12-20T00:00:00Z"),
	by: new mongoose.Types.ObjectId(),
	paper: "red",
};

async function pausedBox(name: string) {
	const seller = await makeTrader("seller");
	const item = await makeItem(1000);
	const itemIds = await giveStakeItems(seller, item._id, 2);
	const { id } = await createMysterybox(seller, {
		itemIds,
		message: "",
		name,
		priceCents: 500,
	});
	await MysteryboxModel.updateOne(
		{ _id: id },
		{ $unset: { contentsShown: 1 } }
	);
	return { id, seller };
}

describe("paused bundles", () => {
	test("each seller is asked once", async () => {
		const at = new Date();
		const { id, seller } = await pausedBox("Old Box");
		await pausedBox("Older Box");
		expect(await askPausedSellers(at)).toEqual({ asked: 2, paused: 2 });
		expect(await askPausedSellers(at)).toEqual({ asked: 0, paused: 2 });
		const notes = await NotificationModel.find({
			recipientId: seller.userId,
			type: "market.mysterybox.paused",
		}).lean();
		expect(notes).toHaveLength(1);
		expect(notes[0]?.message).toContain('"Old Box" is paused');
		await showContents(seller, id);
		expect(await askPausedSellers(at)).toEqual({ asked: 0, paused: 1 });
	});

	test("one with a wrapped present in it stays paused", async () => {
		const { id, seller } = await pausedBox("Gift Box");
		const row = await MysteryboxItemModel.findOne({ boxId: id }).lean();
		await BankItemModel.collection.updateOne(
			{ _id: row?.bankItemId },
			{ $set: { wrap: WRAP } }
		);
		await expect(showContents(seller, id)).rejects.toMatchObject({
			code: "ITEM_WRAPPED",
			status: 409,
		});
		expect((await MysteryboxModel.findById(id).lean())?.contentsShown).not.toBe(
			true
		);
	});

	test("a wrapped present is not in the picker and is refused", async () => {
		const seller = await makeTrader("seller");
		const item = await makeItem(1000);
		const [wrapped = "", plain = ""] = await giveStakeItems(
			seller,
			item._id,
			2
		);
		const row = await InventoryItemModel.findById(wrapped, { _id: 1 }).lean();
		await InventoryItemModel.collection.updateOne(
			{ _id: row?._id },
			{ $set: { wrap: WRAP } }
		);
		expect((await stakeItemsForBox(seller.userId)).map((s) => s.id)).toEqual([
			plain,
		]);
		await expect(
			createMysterybox(seller, {
				itemIds: [plain, wrapped],
				message: "",
				name: "Box",
				priceCents: 500,
			})
		).rejects.toMatchObject({ code: "ITEM_WRAPPED", status: 409 });
		expect(
			await InventoryItemModel.countDocuments({ userId: seller.userId })
		).toBe(2);
	});
});
