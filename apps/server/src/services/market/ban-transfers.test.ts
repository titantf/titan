// Bans and the Marketplace: nothing leaves or reaches a banned account. The
// refusal at each path (send, accept, list, buy, trade for, buy orders, trade
// posts, mystery boxes), what a ban closes in its own transaction, and that
// an expired or lifted ban refuses nothing.
// Requires the local replica set: bun test apps/server/src/services/market
import { describe, expect, test } from "bun:test";
import {
	BanModel,
	InventoryItemModel,
	MarketBuyOrderModel,
	MarketListingModel,
	MysteryboxModel,
	mongoose,
	NotificationModel,
	ServerLogModel,
	TradeOfferModel,
	TradePostModel,
	UserModel,
} from "@hype/db";

import { banFromWebsite, unbanFromWebsite } from "../admin/bans";
import { assertNotBanned, bannedAmong } from "../core/bans";
import { sellToBuyOrder } from "./buy-order-fill";
import { placeBuyOrder } from "./buy-orders";
import type { Actor } from "./common";
import { tradeForListing } from "./listing-trade";
import { buyListing, createListing } from "./listings";
import {
	balanceOf,
	giveItem,
	giveStakeItems,
	makeItem,
	makeTrader,
	offerInput,
	setupMarketDatabase,
} from "./market.fixtures";
import { buyMysterybox, createMysterybox } from "./mysteryboxes";
import { getOrCreateSecret } from "./trade-partner";
import { createPost, type PostInput } from "./trade-post-write";
import { acceptOffer, sendOffer } from "./trades";

setupMarketDatabase();

const HOUR = 3_600_000;
const staff = {
	id: new mongoose.Types.ObjectId(),
	name: "Staff",
	steamId: "76561198000000999",
};

/** A website ban by staff: permanent unless `days` is given. */
const ban = (who: Actor, days?: number) =>
	banFromWebsite(staff, {
		expiresInDays: days,
		reason: "Scamming",
		target: { id: who.userId, label: who.name, steamId: who.steamId },
	});

/** Only the `Ban` row (what an in-game ban of a player without an account leaves). */
const banRow = (who: Actor, until?: Date) =>
	BanModel.create({
		expiresAt: until,
		lengthSeconds: until ? 3600 : 0,
		permanent: !until,
		reason: "Cheating",
		steamId: who.steamId ?? "",
	});

const postInput = (inventoryItemId: string): PostInput => ({
	allowOffers: true,
	hasCredits: 0,
	hasGems: 0,
	hasItems: [inventoryItemId],
	notes: "",
	wants: [{ kind: "offers" }],
});

const ownerOf = async (inventoryItemId: unknown) =>
	String((await InventoryItemModel.findById(inventoryItemId).lean())?.userId);

/** Alice offers her hat and 100 credits to Bob for his hat. */
async function pendingOffer() {
	const alice = await makeTrader("alice", { credits: 1000, gems: 10 });
	const bob = await makeTrader("bob", { credits: 500, gems: 5 });
	const item = await makeItem(1000);
	const a1 = await giveItem(alice, item._id);
	const b1 = await giveItem(bob, item._id);
	const secret = await getOrCreateSecret(bob.userId);
	const { id } = await sendOffer(
		alice,
		offerInput(bob, secret, {
			myCredits: 100,
			myItems: [String(a1._id)],
			theirItems: [String(b1._id)],
		})
	);
	return { a1, alice, b1, bob, id, item, secret };
}

describe("trade offers and bans", () => {
	test("an offer sent before a ban is not accepted after it, whichever side is banned", async () => {
		const { a1, alice, b1, bob, id } = await pendingOffer();
		const senderBan = await banRow(alice);
		await expect(acceptOffer(bob, id)).rejects.toMatchObject({
			code: "PARTNER_BANNED",
			status: 409,
		});
		await BanModel.deleteOne({ _id: senderBan._id });
		await banRow(bob);
		await expect(acceptOffer(bob, id)).rejects.toMatchObject({
			code: "BANNED",
			status: 403,
		});
		// Nothing moved and the offer is still pending.
		expect(await ownerOf(a1._id)).toBe(String(alice.userId));
		expect(await ownerOf(b1._id)).toBe(String(bob.userId));
		expect(await balanceOf(alice)).toEqual({ credits: 1000, gems: 10 });
		expect((await TradeOfferModel.findById(id).lean())?.status).toBe("pending");
	});

	test("the Better Auth mirror on the user refuses like a ban row, until it expires", async () => {
		const { alice, bob, id } = await pendingOffer();
		await UserModel.create({
			_id: alice.userId,
			banExpires: new Date(Date.now() + HOUR),
			banned: true,
			email: `${alice.steamId}@steam.invalid`,
			name: "alice",
			steamId: alice.steamId,
		});
		await expect(acceptOffer(bob, id)).rejects.toMatchObject({
			code: "PARTNER_BANNED",
		});
		await UserModel.updateOne(
			{ _id: alice.userId },
			{ $set: { banExpires: new Date(Date.now() - 1000) } }
		);
		expect(await acceptOffer(bob, id)).toMatchObject({ status: "accepted" });
	});

	test("a banned player sends nothing and nobody sends to a banned player", async () => {
		const alice = await makeTrader("alice", { credits: 1000 });
		const bob = await makeTrader("bob");
		const secret = await getOrCreateSecret(bob.userId);
		const input = offerInput(bob, secret, { myCredits: 100 });
		const aliceBan = await banRow(alice);
		await expect(sendOffer(alice, input)).rejects.toMatchObject({
			code: "BANNED",
		});
		await BanModel.deleteOne({ _id: aliceBan._id });
		await banRow(bob);
		await expect(sendOffer(alice, input)).rejects.toMatchObject({
			code: "PARTNER_BANNED",
		});
		expect(await TradeOfferModel.countDocuments({})).toBe(0);
	});

	test("a ban cancels the pending offers in both directions and tells the other side", async () => {
		const { alice, bob, id, secret: bobSecret } = await pendingOffer();
		const carol = await makeTrader("carol", { credits: 300 });
		const aliceSecret = await getOrCreateSecret(alice.userId);
		const received = await sendOffer(
			carol,
			offerInput(alice, aliceSecret, { myCredits: 50 })
		);
		// An offer between two other players stays.
		const other = await sendOffer(
			carol,
			offerInput(bob, bobSecret, { myCredits: 10 })
		);
		await NotificationModel.deleteMany({});
		await ban(alice, 7);
		const status = async (offerId: string) =>
			(await TradeOfferModel.findById(offerId).lean())?.status;
		expect(await status(id)).toBe("cancelled");
		expect(await status(received.id)).toBe("cancelled");
		expect(await status(other.id)).toBe("pending");
		const notes = await NotificationModel.find({
			type: "trade.cancelled",
		}).lean();
		expect(notes.map((n) => String(n.recipientId)).sort()).toEqual(
			[String(bob.userId), String(carol.userId)].sort()
		);
		const [log] = await ServerLogModel.find({}).lean();
		expect(log?.message).toContain("banned alice for 7 days (Scamming)");
		expect(log?.message).toContain("[closed: 2 trade offers]");
		// The cancelled offer cannot be accepted, also after the ban is lifted.
		await unbanFromWebsite(staff, {
			target: { id: alice.userId, label: "alice", steamId: alice.steamId },
		});
		await expect(acceptOffer(bob, id)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
	});
});

/** Alice has a listing, a buy order, a trade post and a mystery box open. */
async function openTrading() {
	const alice = await makeTrader("alice", { credits: 5000 });
	const bob = await makeTrader("bob", { credits: 5000 });
	const item = await makeItem(1000);
	const wanted = await makeItem(800, "Wanted Hat");
	const listed = await giveItem(alice, item._id);
	const posted = await giveItem(alice, item._id);
	const [boxed] = await giveStakeItems(alice, item._id, 1);
	const listing = await createListing(alice, listed._id, 900);
	const order = await placeBuyOrder(alice, {
		itemId: wanted._id,
		priceCents: 500,
		quantity: 2,
	});
	const post = await createPost(alice, postInput(String(posted._id)));
	const box = await createMysterybox(alice, {
		itemIds: [String(boxed)],
		message: "",
		name: "Box",
		priceCents: 700,
	});
	return { alice, bob, box, boxed, item, listed, listing, order, post, wanted };
}

describe("listings, buy orders, posts and boxes of a banned player", () => {
	test("a timed ban leaves them up, and nobody can take them while it lasts", async () => {
		const t = await openTrading();
		const soldTo = await giveItem(t.bob, t.wanted._id);
		await ban(t.alice, 3);
		expect(
			(await MarketListingModel.findById(t.listing.id).lean())?.status
		).toBe("active");
		expect(
			(await MarketBuyOrderModel.findById(t.order.id).lean())?.status
		).toBe("open");
		expect((await TradePostModel.findById(t.post.id).lean())?.status).toBe(
			"open"
		);
		expect((await MysteryboxModel.findById(t.box.id).lean())?.status).toBe(
			"active"
		);
		const refused = { code: "PARTNER_BANNED", status: 409 };
		await expect(buyListing(t.bob, t.listing.id)).rejects.toMatchObject(
			refused
		);
		// The banned buyer's order is passed over and there is no other one
		// (the pick itself: buy-order-ban-pick.test.ts).
		await expect(sellToBuyOrder(t.bob, soldTo._id, 500)).rejects.toMatchObject({
			code: "NO_BUY_ORDER",
			status: 409,
		});
		await expect(buyMysterybox(t.bob, t.box.id)).rejects.toMatchObject(refused);
		// The refusals changed nothing: listing, order unit, item and credits.
		expect(
			(await MarketListingModel.findById(t.listing.id).lean())?.status
		).toBe("active");
		expect(
			(await MarketBuyOrderModel.findById(t.order.id).lean())?.remaining
		).toBe(2);
		expect(await ownerOf(soldTo._id)).toBe(String(t.bob.userId));
		expect(await balanceOf(t.bob)).toMatchObject({ credits: 5000 });
		const [log] = await ServerLogModel.find({}).lean();
		expect(log?.message).not.toContain("[closed");
	});

	test("a listing that sells for items is not traded for while the seller is banned", async () => {
		const alice = await makeTrader("alice");
		const bob = await makeTrader("bob");
		const item = await makeItem(1000);
		const wanted = await makeItem(800, "Wanted Hat");
		const listed = await giveItem(alice, item._id);
		const given = await giveItem(bob, wanted._id);
		const listing = await createListing(alice, listed._id, 0, [
			{ itemId: wanted._id, quantity: 1 },
		]);
		await banRow(alice, new Date(Date.now() + HOUR));
		await expect(tradeForListing(bob, listing.id)).rejects.toMatchObject({
			code: "PARTNER_BANNED",
		});
		expect(await ownerOf(given._id)).toBe(String(bob.userId));
	});

	test("a permanent ban takes them down and returns what they hold", async () => {
		const t = await openTrading();
		expect(await balanceOf(t.alice)).toMatchObject({ credits: 4000 });
		await ban(t.alice);
		expect(
			(await MarketListingModel.findById(t.listing.id).lean())?.status
		).toBe("removed");
		expect(
			(await MarketBuyOrderModel.findById(t.order.id).lean())?.status
		).toBe("cancelled");
		const post = await TradePostModel.findById(t.post.id).lean();
		expect(post).toMatchObject({
			closedReason: "staff",
			staffReason: "Account banned",
			status: "closed",
		});
		expect((await MysteryboxModel.findById(t.box.id).lean())?.status).toBe(
			"cancelled"
		);
		// The listed and the boxed copy are back, the escrow is back.
		expect(
			await InventoryItemModel.countDocuments({
				itemId: t.item._id,
				userId: t.alice.userId,
			})
		).toBe(3);
		expect(await balanceOf(t.alice)).toMatchObject({ credits: 5000 });
		const [log] = await ServerLogModel.find({}).lean();
		expect(log?.message).toContain("banned alice permanently (Scamming)");
		expect(log?.message).toContain(
			"[closed: 1 listing, 1 buy order ($10.00 returned), 1 trade post, 1 mystery box]"
		);
		await expect(buyListing(t.bob, t.listing.id)).rejects.toMatchObject({
			code: "SOLD",
		});
	});

	test("a banned player opens nothing new", async () => {
		const alice = await makeTrader("alice", { credits: 5000 });
		const item = await makeItem(1000);
		const one = await giveItem(alice, item._id);
		const [two] = await giveStakeItems(alice, item._id, 1);
		await banRow(alice);
		const refused = { code: "BANNED", status: 403 };
		await expect(createListing(alice, one._id, 900)).rejects.toMatchObject(
			refused
		);
		await expect(
			placeBuyOrder(alice, { itemId: item._id, priceCents: 500, quantity: 1 })
		).rejects.toMatchObject(refused);
		await expect(
			createPost(alice, postInput(String(one._id)))
		).rejects.toMatchObject(refused);
		await expect(
			createMysterybox(alice, {
				itemIds: [String(two)],
				message: "",
				name: "Box",
				priceCents: 700,
			})
		).rejects.toMatchObject(refused);
		expect(await balanceOf(alice)).toMatchObject({ credits: 5000 });
	});
});

describe("when a ban ends", () => {
	test("an expired, a revoked and a lifted ban refuse nothing", async () => {
		const { alice, bob, id } = await pendingOffer();
		const soon = new Date(Date.now() + HOUR);
		const row = await banRow(alice, soon);
		const parties = [alice, bob];
		expect(await bannedAmong(parties, new Date())).toEqual([true, false]);
		// The server clock decides: one second after the expiry the ban is over.
		const after = new Date(soon.getTime() + 1000);
		expect(await bannedAmong(parties, after)).toEqual([false, false]);
		await expect(
			assertNotBanned(bob, [alice], new Date())
		).rejects.toMatchObject({ code: "PARTNER_BANNED" });
		await assertNotBanned(bob, [alice], after);
		await BanModel.updateOne(
			{ _id: row._id },
			{ $set: { revokedAt: new Date() } }
		);
		expect(await acceptOffer(bob, id)).toMatchObject({ status: "accepted" });
	});

	test("after an unban the listing can be bought again", async () => {
		const t = await openTrading();
		await ban(t.alice, 3);
		await expect(buyListing(t.bob, t.listing.id)).rejects.toMatchObject({
			code: "PARTNER_BANNED",
		});
		await unbanFromWebsite(staff, {
			target: { id: t.alice.userId, label: "alice", steamId: t.alice.steamId },
		});
		expect(await buyListing(t.bob, t.listing.id)).toMatchObject({ price: 900 });
	});
});
