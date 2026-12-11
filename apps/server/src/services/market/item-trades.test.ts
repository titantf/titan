// Listings that sell for items: what may be asked, "Trade for it" in one
// transaction, two buyers racing, a buyer who lists a wanted copy at the same
// moment, which copies are given, and conservation of items.
import { describe, expect, test } from "bun:test";
import {
	LISTING_WANT_MAX_KINDS,
	LISTING_WANT_MAX_QUANTITY,
} from "@hype/contracts/market-exchange";
import {
	InventoryItemModel,
	MarketListingModel,
	MarketSaleModel,
	NotificationModel,
} from "@hype/db";

import {
	copiesEverywhere,
	copiesOf,
	creditsEverywhere,
	creditsOf,
	fulfilled,
	giveItem,
	makeItem,
	makeUser,
	rejectedCodes,
	setupMarketDb,
} from "./exchange-test-helpers";
import { tradeOptions } from "./item-trades";
import { tradeForListing } from "./listing-trade";
import {
	buyListing,
	createListing,
	listingOverview,
	listingsForItem,
	removeListing,
} from "./listings";
import { itemHistory, itemSummary, recentSales } from "./sales";

setupMarketDb();

async function setup(creditsOnTop = 0) {
	const seller = await makeUser("seller");
	const buyer = await makeUser("buyer", 5000);
	const hat = await makeItem(1000);
	const key = await makeItem(300);
	const crate = await makeItem(0);
	const listed = await giveItem(seller, hat._id, { paidPrice: 700 });
	const { id } = await createListing(seller, listed._id, creditsOnTop, [
		{ itemId: String(key._id), quantity: 2 },
		{ itemId: String(crate._id), quantity: 1 },
	]);
	return { buyer, crate, hat, id, key, seller };
}

describe("listing for items", () => {
	test("what may be asked for", async () => {
		const seller = await makeUser("seller");
		const hat = await makeItem(1000);
		const key = await makeItem(300);
		const giftCard = await makeItem(500, { function: "GiftCard" });
		const expPack = await makeItem(500, { function: "exppack_500" });
		const inv = await giveItem(seller, hat._id);
		const list = (wants: { itemId: string; quantity: number }[], price = 0) =>
			createListing(seller, inv._id, price, wants);
		const want = (item: { _id: unknown }, quantity = 1) => ({
			itemId: String(item._id),
			quantity,
		});
		await expect(list([want(giftCard)])).rejects.toMatchObject({
			code: "WANT_NOT_TRADABLE",
		});
		await expect(list([want(expPack)])).rejects.toMatchObject({
			code: "WANT_NOT_TRADABLE",
		});
		await expect(list([want(key), want(key)])).rejects.toMatchObject({
			code: "INVALID_WANTS",
		});
		await expect(list([want(hat)])).rejects.toMatchObject({
			code: "INVALID_WANTS",
		});
		await expect(
			list([want(key, LISTING_WANT_MAX_QUANTITY + 1)])
		).rejects.toMatchObject({ code: "INVALID_WANTS" });
		const many = await Promise.all(
			Array.from({ length: LISTING_WANT_MAX_KINDS + 1 }, () => makeItem(100))
		);
		await expect(list(many.map((m) => want(m)))).rejects.toMatchObject({
			code: "INVALID_WANTS",
		});
		await expect(
			list([{ itemId: "0123456789abcdef01234567", quantity: 1 }])
		).rejects.toMatchObject({ code: "NOT_FOUND" });
		// Credits on top still obey the 2× cap of the listed item.
		await expect(list([want(key)], 2001)).rejects.toMatchObject({
			code: "PRICE_TOO_HIGH",
		});
		// Nothing was taken from the inventory by the refused attempts.
		expect(await copiesOf(seller, hat._id)).toBe(1);
		const ok = await list([want(key, 2)], 150);
		expect(ok.price).toBe(150);
		const stored = await MarketListingModel.findById(ok.id).lean();
		expect(stored).toMatchObject({ forItems: true, price: 150 });
		expect(stored?.wants).toHaveLength(1);
		expect(await copiesOf(seller, hat._id)).toBe(0);
	});

	test("shown apart from credit listings, with what the viewer has", async () => {
		const { buyer, hat, id, key, seller } = await setup();
		await giveItem(buyer, key._id);
		const credit = await listingsForItem(hat._id);
		expect(credit.items).toEqual([]);
		const forItems = await listingsForItem(hat._id, undefined, 50, {
			kind: "items",
			viewerId: buyer.userId,
		});
		expect(forItems.items).toHaveLength(1);
		expect(forItems.items[0]).toMatchObject({
			forItems: true,
			id,
			price: 0,
			viewerCanFulfil: false,
		});
		expect(forItems.items[0]?.wants.map((w) => [w.quantity, w.have])).toEqual([
			[2, 1],
			[1, 0],
		]);
		// The seller is never told they could take their own listing.
		const own = await listingsForItem(hat._id, undefined, 50, {
			kind: "items",
			viewerId: seller.userId,
		});
		expect(own.items[0]?.viewerCanFulfil).toBe(false);
		const [group] = await listingOverview();
		expect(group).toMatchObject({ count: 1, forItems: 1, minPrice: 0 });
		expect((await itemSummary(String(hat._id))).lowestListing).toBeNull();
	});

	test("a credit buy never takes a listing that asks for items", async () => {
		const { buyer, hat, id } = await setup(100);
		await expect(buyListing(buyer, id)).rejects.toMatchObject({
			code: "ITEMS_REQUIRED",
		});
		expect((await MarketListingModel.findById(id).lean())?.status).toBe(
			"active"
		);
		expect(await creditsOf(buyer)).toBe(5000);
		expect(await copiesOf(buyer, hat._id)).toBe(0);
	});
});

describe("trade for it", () => {
	test("items, credits on top and the listed item move in one go", async () => {
		const { buyer, crate, hat, id, key, seller } = await setup(250);
		const keys = await Promise.all(
			[0, 1, 2].map(() => giveItem(buyer, key._id))
		);
		await giveItem(buyer, crate._id);
		const options = await tradeOptions(buyer.userId, id);
		expect(options.canFulfil).toBe(true);
		expect(options.credits).toBe(250);
		// The plainest copies, oldest first.
		expect(options.wants[0]?.picked).toEqual(
			keys.slice(0, 2).map((k) => String(k._id))
		);
		const before = await creditsEverywhere();
		const result = await tradeForListing(buyer, id);
		expect(result).toMatchObject({ credits: 250, gave: 3 });
		expect(await copiesOf(buyer, hat._id)).toBe(1);
		expect(await copiesOf(buyer, key._id)).toBe(1);
		expect(await copiesOf(buyer, crate._id)).toBe(0);
		expect(await copiesOf(seller, key._id)).toBe(2);
		expect(await copiesOf(seller, crate._id)).toBe(1);
		expect(await creditsOf(buyer)).toBe(4750);
		expect(await creditsOf(seller)).toBe(250);
		expect(await creditsEverywhere()).toBe(before);
		// The shop price paid stays with the listed copy.
		const got = await InventoryItemModel.findOne({
			itemId: hat._id,
			userId: buyer.userId,
		}).lean();
		expect(got?.paidPrice).toBe(700);
		// Recorded with a flag and no credit price, outside every price figure.
		const [sale] = await MarketSaleModel.find({}).lean();
		expect(sale).toMatchObject({
			extraCredits: 250,
			price: 0,
			source: "item_trade",
		});
		expect(await recentSales(String(hat._id))).toMatchObject([
			{ forItems: true, price: 0 },
		]);
		expect(await itemSummary(String(hat._id))).toMatchObject({
			median24h: null,
			volume24h: 0,
		});
		expect((await itemHistory(String(hat._id), "7d")).points).toEqual([]);
		const [note] = await NotificationModel.find({}).lean();
		expect(String(note?.recipientId)).toBe(String(seller.userId));
		// A repeated request of the same buyer answers the trade, moves nothing.
		await tradeForListing(buyer, id);
		expect(await copiesOf(seller, key._id)).toBe(2);
		expect(await creditsOf(buyer)).toBe(4750);
	});

	test("missing a copy, own listing, not enough credits: nothing moves", async () => {
		const { buyer, crate, hat, id, key, seller } = await setup(250);
		await giveItem(buyer, key._id);
		await giveItem(buyer, crate._id);
		await expect(tradeForListing(buyer, id)).rejects.toMatchObject({
			code: "MISSING_ITEMS",
		});
		await expect(tradeForListing(seller, id)).rejects.toMatchObject({
			code: "OWN_LISTING",
		});
		const poor = await makeUser("poor", 10);
		await Promise.all([
			giveItem(poor, key._id),
			giveItem(poor, key._id),
			giveItem(poor, crate._id),
		]);
		await expect(tradeForListing(poor, id)).rejects.toMatchObject({
			code: "INSUFFICIENT_FUNDS",
		});
		expect((await MarketListingModel.findById(id).lean())?.status).toBe(
			"active"
		);
		expect(await copiesOf(poor, key._id)).toBe(2);
		expect(await copiesOf(buyer, key._id)).toBe(1);
		expect(await copiesOf(seller, key._id)).toBe(0);
		expect(await copiesOf(buyer, hat._id)).toBe(0);
		expect(await MarketSaleModel.countDocuments({})).toBe(0);
		// The seller can still take the listing back.
		await removeListing(seller, id);
		expect(await copiesOf(seller, hat._id)).toBe(1);
	});

	test("the buyer chooses which copies; equipped and favourited ones only when picked", async () => {
		const { buyer, crate, id, key, seller } = await setup();
		const equipped = await giveItem(buyer, key._id, { loadoutSlot: 2 });
		const favourite = await giveItem(buyer, key._id, { favourite: true });
		const plain = await giveItem(buyer, key._id);
		const box = await giveItem(buyer, crate._id);
		// By default only one plain key: not enough, and the others are not touched.
		await expect(tradeForListing(buyer, id)).rejects.toMatchObject({
			code: "MISSING_ITEMS",
		});
		const options = await tradeOptions(buyer.userId, id);
		expect(options.wants[0]?.copies).toHaveLength(3);
		expect(options.wants[0]?.picked).toEqual([String(plain._id)]);
		const pick = (ids: { _id: unknown }[]) => ids.map((i) => String(i._id));
		// Not what was asked: too few, a copy twice, somebody else's copy.
		await expect(
			tradeForListing(buyer, id, pick([plain, box]))
		).rejects.toMatchObject({ code: "MISSING_ITEMS" });
		await expect(
			tradeForListing(buyer, id, pick([plain, plain, box]))
		).rejects.toMatchObject({ code: "MISSING_ITEMS" });
		const others = await giveItem(seller, key._id);
		await expect(
			tradeForListing(buyer, id, pick([plain, others, box]))
		).rejects.toMatchObject({ code: "MISSING_ITEMS" });
		await tradeForListing(buyer, id, pick([equipped, favourite, box]));
		expect(await copiesOf(buyer, key._id)).toBe(1);
		const kept = await InventoryItemModel.findOne({
			itemId: key._id,
			userId: buyer.userId,
		}).lean();
		expect(String(kept?._id)).toBe(String(plain._id));
		const given = await InventoryItemModel.find({
			_id: { $in: [equipped._id, favourite._id] },
		}).lean();
		for (const row of given) {
			expect(String(row.userId)).toBe(String(seller.userId));
			expect(row.favourite).toBe(false);
			expect(row.loadoutSlot).toBeNull();
		}
	});

	test("two buyers at once: one gets it, the other keeps everything", async () => {
		const { crate, hat, id, key, seller } = await setup();
		const buyers = await Promise.all(
			[0, 1, 2, 3, 4, 5].map((n) => makeUser(`buyer-${n}`, 100))
		);
		for (const b of buyers) {
			// biome-ignore lint/performance/noAwaitInLoops: setup in order
			await Promise.all([
				giveItem(b, key._id),
				giveItem(b, key._id),
				giveItem(b, crate._id),
			]);
		}
		const totals = await Promise.all(
			[hat, key, crate].map((i) => copiesEverywhere(i._id))
		);
		const results = await Promise.allSettled(
			buyers.map((b) => tradeForListing(b, id))
		);
		expect(fulfilled(results)).toHaveLength(1);
		expect(await MarketSaleModel.countDocuments({})).toBe(1);
		expect(await copiesOf(seller, key._id)).toBe(2);
		expect(await copiesOf(seller, crate._id)).toBe(1);
		const hats = await Promise.all(buyers.map((b) => copiesOf(b, hat._id)));
		expect(hats.filter((n) => n === 1)).toHaveLength(1);
		const keys = await Promise.all(buyers.map((b) => copiesOf(b, key._id)));
		expect(keys.filter((n) => n === 2)).toHaveLength(5);
		expect(
			await Promise.all([hat, key, crate].map((i) => copiesEverywhere(i._id)))
		).toEqual(totals);
	});

	test("a buyer who lists a wanted copy at the same moment: one of the two happens", async () => {
		for (let round = 0; round < 6; round += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: rounds run one after another
			const { buyer, crate, hat, id, key, seller } = await setup();
			const [first] = await Promise.all([
				giveItem(buyer, key._id),
				giveItem(buyer, key._id),
				giveItem(buyer, crate._id),
			]);
			const totals = await Promise.all(
				[hat, key, crate].map((i) => copiesEverywhere(i._id))
			);
			const [traded, listed] = await Promise.allSettled([
				tradeForListing(buyer, id),
				createListing(buyer, first._id, 100),
			]);
			// Never both with the same copy: the buyer has it listed or gave it.
			if (traded.status === "fulfilled" && listed.status === "fulfilled") {
				throw new Error("the same copy was traded away and listed");
			}
			if (traded.status === "fulfilled") {
				expect(await copiesOf(seller, key._id)).toBe(2);
				expect(await copiesOf(buyer, hat._id)).toBe(1);
			} else if (listed.status === "fulfilled") {
				expect(rejectedCodes([traded])).not.toEqual([]);
				expect(await copiesOf(seller, key._id)).toBe(0);
				expect(await copiesOf(buyer, key._id)).toBe(1);
				expect(await copiesOf(buyer, hat._id)).toBe(0);
			}
			expect(
				await Promise.all([hat, key, crate].map((i) => copiesEverywhere(i._id)))
			).toEqual(totals);
		}
	});
});
