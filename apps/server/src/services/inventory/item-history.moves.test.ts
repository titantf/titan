// Item history: every change of place or owner (market, trades, items
// held by games and mystery boxes) writes exactly one correct entry in the
// same transaction, and a failed or lost race writes nothing.
import { describe, expect, test } from "bun:test";
import {
	BankItemModel,
	InventoryItemModel,
	MarketListingModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { buyListing, createListing, removeListing } from "../market/listings";
import {
	buyMysterybox,
	cancelMysterybox,
	createMysterybox,
} from "../market/mysteryboxes";
import { getOrCreateSecret } from "../market/trade-partner";
import { acceptOffer, sendOffer } from "../market/trades";
import {
	actor,
	entriesOf,
	eventsOf,
	giveCopy as give,
	lastAgrees,
	makePlayer,
	makeStoreItem,
	rowIdOf,
	setupHistoryDb,
	sendTrade as trade,
	whereIs,
} from "./history-test-helpers";
import {
	awardHeldItems,
	holdItems,
	reholdItems,
	releaseHeldItems,
	returnBankedItems,
} from "./holds";
import { BANK_RETIRED_VIA } from "./item-gateway-banked";
import { deleteItem } from "./items";

setupHistoryDb();

describe("market", () => {
	test("list, buy: the serial survives and each step is one entry with the price", async () => {
		const seller = await makePlayer("seller");
		const buyer = await makePlayer("buyer", { credits: 5000 });
		const hat = await makeStoreItem({ price: 1000 });
		const copy = await give(seller, hat._id);
		const listing = await createListing(actor(seller), copy.id, 410);
		expect(await InventoryItemModel.countDocuments({})).toBe(0);
		expect(await whereIs(copy.serial)).toEqual({
			holderId: String(seller.userId),
			location: "market",
		});
		await buyListing(actor(buyer), listing.id);
		const entries = await entriesOf(copy.serial);
		expect(entries.map((e) => e.event)).toEqual(["created", "listed", "sold"]);
		expect(entries[1]).toMatchObject({
			location: "market",
			price: 410,
			refId: listing.id,
			refType: "MarketListing",
		});
		expect(entries[2]).toMatchObject({ location: "inventory", price: 410 });
		expect(String(entries[2]?.fromUserId)).toBe(String(seller.userId));
		expect(String(entries[2]?.toUserId)).toBe(String(buyer.userId));
		const row = await InventoryItemModel.findOne({
			userId: buyer.userId,
		}).lean();
		expect(row?.serial).toBe(copy.serial);
		expect(await lastAgrees(copy.serial)).toBe(true);
	});

	test("unlist returns the same serial to the seller", async () => {
		const seller = await makePlayer("seller");
		const hat = await makeStoreItem({ price: 1000 });
		const copy = await give(seller, hat._id);
		const listing = await createListing(actor(seller), copy.id, 500);
		await removeListing(actor(seller), listing.id);
		expect(await eventsOf(copy.serial)).toEqual([
			"created",
			"listed",
			"unlisted",
		]);
		expect(await lastAgrees(copy.serial)).toBe(true);
	});

	test("two buyers race for one listing: one sale, one entry, credits conserved", async () => {
		const seller = await makePlayer("seller");
		const one = await makePlayer("one", { credits: 5000 });
		const two = await makePlayer("two", { credits: 5000 });
		const hat = await makeStoreItem({ price: 1000 });
		const copy = await give(seller, hat._id);
		const listing = await createListing(actor(seller), copy.id, 700);
		const results = await Promise.allSettled([
			buyListing(actor(one), listing.id),
			buyListing(actor(two), listing.id),
		]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(
			(await eventsOf(copy.serial)).filter((e) => e === "sold")
		).toHaveLength(1);
		const profiles = await ProfileModel.find({}).lean();
		expect(profiles.reduce((sum, p) => sum + (p.credits ?? 0), 0)).toBe(10_000);
		expect(await lastAgrees(copy.serial)).toBe(true);
	});

	test("a buyer who cannot pay: the sale rolls back and writes no entry", async () => {
		const seller = await makePlayer("seller");
		const poor = await makePlayer("poor", { credits: 1 });
		const hat = await makeStoreItem({ price: 1000 });
		const copy = await give(seller, hat._id);
		const listing = await createListing(actor(seller), copy.id, 700);
		await expect(buyListing(actor(poor), listing.id)).rejects.toBeDefined();
		expect(await eventsOf(copy.serial)).toEqual(["created", "listed"]);
		expect(await MarketListingModel.countDocuments({ status: "active" })).toBe(
			1
		);
	});
});

describe("trades", () => {
	test("both directions: each traded item gets one entry and shows no price", async () => {
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		const hat = await makeStoreItem();
		const mine = await give(ann, hat._id);
		const theirs = await give(bob, hat._id);
		const secret = await getOrCreateSecret(bob.userId);
		const offer = await sendOffer(actor(ann), {
			message: "",
			myCredits: 0,
			myGems: 0,
			myItems: [mine.id],
			partner: String(bob.userId),
			secret,
			theirCredits: 0,
			theirGems: 0,
			theirItems: [theirs.id],
		});
		await acceptOffer(actor(bob), offer.id);
		const [, toBob] = await entriesOf(mine.serial);
		const [, toAnn] = await entriesOf(theirs.serial);
		expect(toBob).toMatchObject({
			event: "traded",
			refId: offer.id,
			refType: "TradeOffer",
		});
		expect(toBob?.price).toBeUndefined();
		expect(String(toBob?.toUserId)).toBe(String(bob.userId));
		expect(String(toAnn?.fromUserId)).toBe(String(bob.userId));
		expect(String(toAnn?.toUserId)).toBe(String(ann.userId));
		expect(await eventsOf(mine.serial)).toHaveLength(2);
		expect(await eventsOf(theirs.serial)).toHaveLength(2);
		expect(await lastAgrees(mine.serial)).toBe(true);
		expect(await lastAgrees(theirs.serial)).toBe(true);
	});

	test("one item in two offers, both accepted at once: one wins, one entry", async () => {
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		const cat = await makePlayer("cat");
		const hat = await makeStoreItem();
		const copy = await give(ann, hat._id);
		const toBob = await trade(ann, bob, [copy.id]);
		const toCat = await trade(ann, cat, [copy.id]);
		const results = await Promise.allSettled([
			acceptOffer(actor(bob), toBob),
			acceptOffer(actor(cat), toCat),
		]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await eventsOf(copy.serial)).toEqual(["created", "traded"]);
		expect(await lastAgrees(copy.serial)).toBe(true);
	});

	test("an offer whose item is gone is voided and writes no entry", async () => {
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		const hat = await makeStoreItem();
		const copy = await give(ann, hat._id);
		const kept = await give(bob, hat._id);
		const secret = await getOrCreateSecret(bob.userId);
		const offer = await sendOffer(actor(ann), {
			message: "",
			myCredits: 0,
			myGems: 0,
			myItems: [copy.id],
			partner: String(bob.userId),
			secret,
			theirCredits: 0,
			theirGems: 0,
			theirItems: [kept.id],
		});
		await deleteItem(ann, copy.id);
		await expect(acceptOffer(actor(bob), offer.id)).rejects.toMatchObject({
			code: "TRADE_INVALID",
		});
		// Bob's item was not moved, and nothing was written for it.
		expect(await eventsOf(kept.serial)).toEqual(["created"]);
		expect(await eventsOf(copy.serial)).toEqual(["created", "destroyed"]);
	});
});

describe("held items", () => {
	const refOf = (refType: string) => ({
		refId: new mongoose.Types.ObjectId(),
		refType,
	});

	test("a stake and back keeps the serial and the row id: locked, unlocked", async () => {
		const player = await makePlayer("player");
		const hat = await makeStoreItem();
		const copy = await give(player, hat._id);
		const flip = refOf("Coinflip");
		await withTransaction((session) =>
			holdItems(player.userId, [copy.id], flip, session)
		);
		expect(await whereIs(copy.serial)).toEqual({
			holderId: String(player.userId),
			location: "bank",
		});
		expect(await lastAgrees(copy.serial)).toBe(true);
		expect(await releaseHeldItems(flip)).toBe(1);
		expect(await eventsOf(copy.serial)).toEqual([
			"created",
			"locked",
			"unlocked",
		]);
		expect(await rowIdOf(copy.serial)).toBe(copy.id);
		expect(await lastAgrees(copy.serial)).toBe(true);
	});

	test("a game holds, re-points, returns or awards items (coinflip, lottery, giveaway)", async () => {
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		const hat = await makeStoreItem();
		const returned = await give(ann, hat._id);
		const won = await give(ann, hat._id);
		const flip = refOf("Coinflip");
		const lottery = refOf("Lottery");
		const give2 = refOf("Giveaway");
		await withTransaction(async (session) => {
			const held = await holdItems(ann.userId, [returned.id], flip, session);
			await reholdItems(
				held.map((copy) => copy.id),
				flip,
				lottery,
				session
			);
		});
		await releaseHeldItems(lottery);
		await withTransaction(async (session) => {
			await holdItems(ann.userId, [won.id], give2, session);
			await awardHeldItems(give2, bob, session);
		});
		const a = await entriesOf(returned.serial);
		expect(a.map((e) => e.event)).toEqual([
			"created",
			"locked",
			"locked",
			"unlocked",
		]);
		expect(a[1]).toMatchObject({
			location: "bank",
			refType: "Coinflip",
			via: "coinflip",
		});
		expect(a[2]).toMatchObject({ refType: "Lottery", via: "lottery" });
		expect(a[3]).toMatchObject({ location: "inventory" });
		const b = await entriesOf(won.serial);
		expect(b.map((e) => e.event)).toEqual(["created", "locked", "won"]);
		expect(b[2]).toMatchObject({ location: "inventory", via: "giveaway" });
		expect(String(b[2]?.toUserId)).toBe(String(bob.userId));
		expect(await whereIs(won.serial)).toEqual({
			holderId: String(bob.userId),
			location: "inventory",
		});
		expect(await lastAgrees(returned.serial)).toBe(true);
		expect(await lastAgrees(won.serial)).toBe(true);
	});

	test("a held item cannot be staked again or listed while the game runs", async () => {
		const player = await makePlayer("player");
		const hat = await makeStoreItem();
		const copy = await give(player, hat._id);
		const flip = refOf("Coinflip");
		await withTransaction((session) =>
			holdItems(player.userId, [copy.id], flip, session)
		);
		await expect(
			withTransaction((session) =>
				holdItems(player.userId, [copy.id], refOf("Jackpot"), session)
			)
		).rejects.toMatchObject({ code: "ITEM_UNAVAILABLE" });
		await expect(createListing(actor(player), copy.id, 500)).rejects.toThrow();
		expect(await eventsOf(copy.serial)).toEqual(["created", "locked"]);
		expect(await BankItemModel.countDocuments({ deleted: false })).toBe(1);
	});

	test("a mystery box holds its items, a sale hands them over without a price, a cancel returns them", async () => {
		const seller = await makePlayer("seller");
		const buyer = await makePlayer("buyer", { credits: 5000 });
		const hat = await makeStoreItem();
		const sold = await give(seller, hat._id);
		const kept = await give(seller, hat._id);
		const box = await createMysterybox(actor(seller), {
			itemIds: [sold.id],
			message: "",
			name: "Box",
			priceCents: 900,
		});
		const other = await createMysterybox(actor(seller), {
			itemIds: [kept.id],
			message: "",
			name: "Other",
			priceCents: 900,
		});
		await buyMysterybox(actor(buyer), box.id);
		await cancelMysterybox(actor(seller), other.id);
		const a = await entriesOf(sold.serial);
		expect(a.map((e) => e.event)).toEqual(["created", "locked", "sold"]);
		expect(a[2]).toMatchObject({ location: "inventory", via: "mysterybox" });
		expect(a[2]?.price).toBeUndefined();
		expect(String(a[2]?.toUserId)).toBe(String(buyer.userId));
		expect(await whereIs(sold.serial)).toEqual({
			holderId: String(buyer.userId),
			location: "inventory",
		});
		expect(await eventsOf(kept.serial)).toEqual([
			"created",
			"locked",
			"unlocked",
		]);
		expect(await rowIdOf(kept.serial)).toBe(kept.id);
		expect(await lastAgrees(sold.serial)).toBe(true);
		expect(await lastAgrees(kept.serial)).toBe(true);
	});
});

describe("the retired bank", () => {
	test("items left in the old bank go back to their inventories, once", async () => {
		const player = await makePlayer("saver");
		const hat = await makeStoreItem();
		const copy = await give(player, hat._id);
		// A row as the old bank left it: deposited, held by nothing.
		await InventoryItemModel.deleteOne({ _id: copy.id });
		await BankItemModel.create({
			itemId: hat._id,
			serial: copy.serial,
			sourceInventoryItemId: copy.id,
			steamId: player.steamId,
			userId: player.userId,
		});
		// A copy a game holds is not touched.
		const staked = await give(player, hat._id);
		await withTransaction((session) =>
			holdItems(
				player.userId,
				[staked.id],
				{
					refId: new mongoose.Types.ObjectId(),
					refType: "Coinflip",
				},
				session
			)
		);
		expect(await returnBankedItems()).toBe(1);
		expect(await returnBankedItems()).toBe(0);
		const entries = await entriesOf(copy.serial);
		expect(entries.map((e) => e.event)).toEqual(["created", "unbanked"]);
		expect(entries[1]).toMatchObject({
			location: "inventory",
			via: BANK_RETIRED_VIA,
		});
		expect(await rowIdOf(copy.serial)).toBe(copy.id);
		expect(await lastAgrees(copy.serial)).toBe(true);
		expect(await whereIs(staked.serial)).toMatchObject({ location: "bank" });
	});
});
