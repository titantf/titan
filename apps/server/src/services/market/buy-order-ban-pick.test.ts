// Selling into buy orders while a buyer is banned: the banned buyer's order
// stays as it is and is passed over, so it never stands in front of the
// orders behind it. The pick reads the one ban definition (a Ban row or the
// user mirror) in the sale's transaction.
// Requires the local replica set: bun test apps/server/src/services/market
import { describe, expect, test } from "bun:test";
import {
	BanModel,
	InventoryItemModel,
	MarketBuyOrderModel,
	mongoose,
	UserModel,
} from "@hype/db";

import { banFromWebsite } from "../admin/bans";
import { sellToBuyOrder } from "./buy-order-fill";
import { itemViewerState, ORDER_PICK_BATCH } from "./buy-order-views";
import { placeBuyOrder } from "./buy-orders";
import type { Actor, Id } from "./common";
import { resolveStoreItem } from "./listings";
import {
	balanceOf,
	giveItem,
	makeItem,
	makeTrader,
	setupMarketDatabase,
} from "./market.fixtures";
import { sellerProceeds } from "./settlement";

setupMarketDatabase();

const HOUR = 3_600_000;
const staff = {
	id: new mongoose.Types.ObjectId(),
	name: "Staff",
	steamId: "76561198000000999",
};

/** Only the `Ban` row: what an in-game ban leaves, with no user document. */
const banRow = (who: Actor, until: Date) =>
	BanModel.create({
		expiresAt: until,
		lengthSeconds: 3600,
		permanent: false,
		reason: "Cheating",
		steamId: who.steamId ?? "",
	});

const order = async (id: string) => {
	const doc = await MarketBuyOrderModel.findById(id).lean();
	return { remaining: doc?.remaining, status: doc?.status };
};
const ownerOf = async (inventoryItemId: unknown) =>
	String((await InventoryItemModel.findById(inventoryItemId).lean())?.userId);

/** A buyer with an open order for `itemId` at `priceCents`. */
async function bidder(name: string, itemId: Id, priceCents: number) {
	const who = await makeTrader(name, { credits: 5000 });
	const placed = await placeBuyOrder(who, { itemId, priceCents, quantity: 2 });
	return { id: placed.id, who };
}

/** Alice bids 600 and Carol 500 for a hat that Bob owns two copies of. */
async function twoBids() {
	const item = await makeItem(800, "Wanted Hat");
	const top = await bidder("alice", item._id, 600);
	const next = await bidder("carol", item._id, 500);
	const bob = await makeTrader("bob");
	const copy = await giveItem(bob, item._id);
	return { bob, copy, item, next, top };
}

describe("selling into buy orders while a buyer is banned", () => {
	test("the sale passes over the banned buyer's top order and takes the next one at its price", async () => {
		const t = await twoBids();
		await banFromWebsite(staff, {
			expiresInDays: 3,
			reason: "Scamming",
			target: {
				id: t.top.who.userId,
				label: "alice",
				steamId: t.top.who.steamId,
			},
		});
		const sold = await sellToBuyOrder(t.bob, t.copy._id, 500);
		expect(sold.price).toBe(500);
		expect(await ownerOf(t.copy._id)).toBe(String(t.next.who.userId));
		expect(await balanceOf(t.bob)).toMatchObject({
			credits: sellerProceeds(500).net,
		});
		// The banned buyer's order is untouched: both units and its escrow.
		expect(await order(t.top.id)).toEqual({ remaining: 2, status: "open" });
		expect(await balanceOf(t.top.who)).toMatchObject({ credits: 5000 - 1200 });
		expect(await order(t.next.id)).toEqual({ remaining: 1, status: "open" });
	});

	test("a Ban row alone counts, on the item page too, and at the banned order's price nothing is sold", async () => {
		const t = await twoBids();
		await banRow(t.top.who, new Date(Date.now() + HOUR));
		const view = await resolveStoreItem(String(t.item._id));
		if (!view) {
			throw new Error("item view");
		}
		// The price shown to the seller is the one they can really sell into.
		expect((await itemViewerState(t.bob.userId, view)).sellNow).toBe(500);
		// Asking for the banned order's price names the real highest order.
		await expect(sellToBuyOrder(t.bob, t.copy._id, 600)).rejects.toMatchObject({
			code: "NO_BUY_ORDER",
			details: { topOrder: 500 },
			status: 409,
		});
		expect(await ownerOf(t.copy._id)).toBe(String(t.bob.userId));
		expect(await order(t.top.id)).toEqual({ remaining: 2, status: "open" });
		expect(await order(t.next.id)).toEqual({ remaining: 2, status: "open" });
	});

	test("the user mirror counts the same, and only banned orders means no order", async () => {
		const item = await makeItem(800, "Wanted Hat");
		const top = await bidder("alice", item._id, 600);
		const bob = await makeTrader("bob");
		const copy = await giveItem(bob, item._id);
		await UserModel.create({
			_id: top.who.userId,
			banExpires: new Date(Date.now() + HOUR),
			banned: true,
			email: `${top.who.steamId}@steam.invalid`,
			name: "alice",
			steamId: top.who.steamId,
		});
		await expect(sellToBuyOrder(bob, copy._id, 1)).rejects.toMatchObject({
			code: "NO_BUY_ORDER",
			details: { topOrder: null },
			status: 409,
		});
		expect(await ownerOf(copy._id)).toBe(String(bob.userId));
		expect(await balanceOf(bob)).toMatchObject({ credits: 0 });
		expect(await order(top.id)).toEqual({ remaining: 2, status: "open" });
	});

	test("when the ban is over the top order is sold into again", async () => {
		const t = await twoBids();
		const row = await banRow(t.top.who, new Date(Date.now() + HOUR));
		await BanModel.updateOne(
			{ _id: row._id },
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		expect((await sellToBuyOrder(t.bob, t.copy._id, 500)).price).toBe(600);
		expect(await ownerOf(t.copy._id)).toBe(String(t.top.who.userId));
		expect(await order(t.next.id)).toEqual({ remaining: 2, status: "open" });
	});

	test("more banned buyers than one read still leave the order behind them reachable", async () => {
		const item = await makeItem(800, "Wanted Hat");
		const until = new Date(Date.now() + HOUR);
		const banned = await Promise.all(
			Array.from({ length: ORDER_PICK_BATCH + 1 }, (_, i) =>
				bidder(`banned${i}`, item._id, 700 + i)
			)
		);
		await Promise.all(banned.map((b) => banRow(b.who, until)));
		const good = await bidder("carol", item._id, 500);
		const bob = await makeTrader("bob");
		const copy = await giveItem(bob, item._id);
		expect((await sellToBuyOrder(bob, copy._id, 500)).price).toBe(500);
		expect(await ownerOf(copy._id)).toBe(String(good.who.userId));
		expect(
			await MarketBuyOrderModel.countDocuments({ remaining: 2, status: "open" })
		).toBe(banned.length);
	});
});
