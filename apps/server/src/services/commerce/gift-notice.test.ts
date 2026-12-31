// The notice of a gift: "a" or "an" from the word that follows (#2293).
import { expect, test } from "bun:test";

import {
	FoundEntryModel,
	InventoryItemModel,
	NotificationModel,
} from "@hype/db";
import { listLedger } from "./ledger";
import { buyGiftCard, buyPlusGift } from "./shop";
import { makeItem, makeUser, setupTestDb } from "./test-helpers";

setupTestDb("gift-notice");

const key = () => crypto.randomUUID();

const historyOf = async (userId: unknown) =>
	(await listLedger(String(userId), { limit: 10 })).items.map((r) => r.text);

test.each([
	["$5 Gift Card", "Common", "a Common $5 Gift Card"],
	["$5 Gift Card", "Uncommon", "an Uncommon $5 Gift Card"],
	["$8 Gift Card", "", "an $8 Gift Card"],
	["$10 Gift Card", "", "a $10 Gift Card"],
])("gift notice reads right: %s, %s", async (name, quality, words) => {
	const buyer = await makeUser({ credits: 2000 });
	const friend = await makeUser();
	const card = await makeItem({
		function: "Item_Gift5",
		name,
		price: 1000,
		quality,
	});
	await buyGiftCard(buyer, card, String(friend), key());
	const notice = await NotificationModel.findOne({
		recipientId: friend,
	}).lean();
	expect(notice?.message).toEndWith(` has gifted you ${words}.`);
	expect(await historyOf(buyer)).not.toContain(`Bought ${name}`);
});

test.each([
	["Item_Gift10", buyGiftCard],
	["Item_Plus1", buyPlusGift],
])("%s bought for yourself arrives without a gift notice", async (fn, buy) => {
	const buyer = await makeUser({ credits: 2000, gems: 2000 });
	const name = "Kept Gift";
	const item = await makeItem({ function: fn, name, price: 1000 });
	const requestId = key();
	const bought = await buy(buyer, item, String(buyer), requestId);
	expect(bought.recipient).toBeNull();
	const again = await buy(buyer, item, String(buyer), requestId);
	expect(again).toMatchObject({ recipient: null, replayed: true });
	expect(await InventoryItemModel.countDocuments({ userId: buyer })).toBe(1);
	expect(await NotificationModel.countDocuments({ recipientId: buyer })).toBe(
		0
	);
	expect(await FoundEntryModel.countDocuments({ userId: buyer })).toBe(0);
	expect(await historyOf(buyer)).toContain(`Bought ${name}`);
});
