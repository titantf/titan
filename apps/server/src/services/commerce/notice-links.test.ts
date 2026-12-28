// A notification about something bought or given opens the page where it is:
// the message names that page, and without a link the list opens nothing.
import { describe, expect, test } from "bun:test";
import { mongoose, NotificationModel } from "@hype/db";

import { linkFor } from "../core/notifications";
import { adminAddGems } from "./exchange-grants";
import { handleOrderPaid } from "./polar";
import { makeItem, makeUser, polarOrder, setupTestDb } from "./test-helpers";
import { getProfileByUserId } from "./users";

setupTestDb("notice-links");

const IDS = {
	exchange: "prod_ex",
	expPack: "prod_exp",
	giftcard: "prod_gc",
	titanPlus: "prod_plus",
};

/** Where the notifications of `type` that the player got lead to. */
async function linksOf(recipientId: mongoose.Types.ObjectId, type: string) {
	const notes = await NotificationModel.find({ recipientId, type }).lean();
	return notes.map((note) => linkFor(note));
}

describe("a notification about something bought or given", () => {
	test("a gift card opens the page that takes the code", async () => {
		const u = await makeUser();
		await handleOrderPaid(polarOrder(u, { productId: "prod_gc" }), IDS);
		const notes = await NotificationModel.find({ recipientId: u }).lean();
		expect(
			notes.filter((n) => n.title === "Gift Card Ready").map((n) => linkFor(n))
		).toEqual(["/promotions"]);
	});

	test("an EXP pack opens the inventory that it is in", async () => {
		const u = await makeUser();
		const itemId = await makeItem({ function: "Item_ExpPack1", price: 300 });
		await handleOrderPaid(
			polarOrder(u, {
				product: { metadata: { itemId, quantity: 1 }, name: "EXP" },
				productId: "prod_exp",
			}),
			IDS
		);
		expect(await linksOf(u, "exppack.delivered")).toEqual(["/inventory"]);
	});

	test("Titan+ opens the player's plan", async () => {
		const u = await makeUser();
		await handleOrderPaid(
			polarOrder(u, {
				billingReason: "subscription_create",
				netAmount: 239,
				productId: "prod_plus",
				subscription: { recurringInterval: "month", recurringIntervalCount: 1 },
				subscriptionId: "sub_links",
			}),
			IDS
		);
		expect(await linksOf(u, "plus.renewed")).toEqual(["/plus/plan"]);
	});

	test("gems from a promotion open the wallet's history", async () => {
		const u = await makeUser();
		await adminAddGems(await getProfileByUserId(u), 500, true, {
			id: new mongoose.Types.ObjectId(),
			name: "root",
		});
		expect(await linksOf(u, "exchange.promotion")).toEqual(["/bank/history"]);
	});
});
