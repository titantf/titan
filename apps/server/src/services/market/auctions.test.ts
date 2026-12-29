// The auction house (#535): starting, bidding and cancelling. Every bid is
// held in full, an outbid player has their credits back at once, and two bids
// at the same moment never both count.
// Requires the local replica set: bun test apps/server/src/services/market
import { describe, expect, test } from "bun:test";
import { AUCTION_RULES, HOUR_MS } from "@hype/contracts/auction-rules";
import {
	AccountDeletionModel,
	InventoryItemModel,
	MarketAuctionBidModel,
	MarketAuctionModel,
	mongoose,
	SessionModel,
	StoreItemModel,
} from "@hype/db";

import {
	auctionOf,
	copiesWithHeld,
	creditsWithBids,
	endAt,
	ledgerSum,
	noticesOf,
	runningAuction,
} from "./auction-test-helpers";
import { auctionDetail, auctionView, listAuctions } from "./auction-views";
import { cancelAuction, placeBid, startAuction } from "./auctions";
import {
	copiesOf,
	creditsOf,
	fulfilled,
	giveItem,
	makeItem,
	makeUser,
	rejectedCodes,
	setupMarketDb,
} from "./exchange-test-helpers";

setupMarketDb();

const { extensionMs } = AUCTION_RULES;

describe("starting an auction", () => {
	test("holds the item and uses the price cap of a listing", async () => {
		const { id, item, seller } = await runningAuction({ buyout: 1500 });
		expect(await copiesOf(seller, item._id)).toBe(0);
		expect(await copiesWithHeld(item._id)).toBe(1);
		expect(await auctionOf(id)).toMatchObject({
			bidCount: 0,
			buyout: 1500,
			cap: 2000,
			startPrice: 100,
			status: "active",
		});
	});

	test("refuses prices and durations outside the rules, and moves nothing", async () => {
		const seller = await makeUser("seller");
		const item = await makeItem(1000);
		const row = await giveItem(seller, item._id);
		const base = {
			buyout: null,
			durationMs: 12 * HOUR_MS,
			inventoryItemId: row._id,
			startPrice: 100,
		};
		const cases = [
			[{ startPrice: 9 }, "PRICE_TOO_LOW"],
			[{ startPrice: 0 }, "INVALID_PRICE"],
			[{ startPrice: 2001 }, "PRICE_TOO_HIGH"],
			[{ buyout: 109 }, "BUYOUT_TOO_LOW"],
			[{ buyout: 2001 }, "PRICE_TOO_HIGH"],
			[{ durationMs: HOUR_MS }, "INVALID_DURATION"],
		] as const;
		for (const [change, code] of cases) {
			// biome-ignore lint/performance/noAwaitInLoops: one refusal at a time
			await expect(
				startAuction(seller, { ...base, ...change })
			).rejects.toMatchObject({ code });
		}
		expect(await copiesOf(seller, item._id)).toBe(1);
		expect(await MarketAuctionModel.countDocuments()).toBe(0);
	});

	test("refuses a favourite, somebody else's item and an item staff took off the Marketplace", async () => {
		const seller = await makeUser("seller");
		const other = await makeUser("other");
		const item = await makeItem(1000);
		const locked = await makeItem(1000, { isMarketable: false });
		const input = { buyout: null, durationMs: 24 * HOUR_MS, startPrice: 100 };
		const favourite = await giveItem(seller, item._id, { favourite: true });
		const foreign = await giveItem(other, item._id);
		const refused = await giveItem(seller, locked._id);
		const cases = [
			[favourite._id, "FAVOURITE"],
			[foreign._id, "NOT_FOUND"],
			[refused._id, "NOT_TRADABLE"],
		] as const;
		for (const [inventoryItemId, code] of cases) {
			// biome-ignore lint/performance/noAwaitInLoops: one refusal at a time
			await expect(
				startAuction(seller, { ...input, inventoryItemId })
			).rejects.toMatchObject({ code });
		}
	});

	test("one item starts one auction, also when it is sent many times at once", async () => {
		const seller = await makeUser("seller");
		const item = await makeItem(1000);
		const row = await giveItem(seller, item._id);
		const results = await Promise.allSettled(
			Array.from({ length: 6 }, () =>
				startAuction(seller, {
					buyout: null,
					durationMs: 24 * HOUR_MS,
					inventoryItemId: row._id,
					startPrice: 100,
				})
			)
		);
		expect(fulfilled(results)).toHaveLength(1);
		expect(await copiesWithHeld(item._id)).toBe(1);
	});
});

describe("bidding", () => {
	test("holds the bid; a higher one gives it back and tells the player", async () => {
		const { id } = await runningAuction();
		const ann = await makeUser("ann", 1000);
		const bob = await makeUser("bob", 1000);
		const total = await creditsWithBids();
		await placeBid(ann, id, 100);
		expect(await creditsOf(ann)).toBe(900);
		await placeBid(bob, id, 300);
		expect(await creditsOf(ann)).toBe(1000);
		expect(await creditsOf(bob)).toBe(700);
		expect(await creditsWithBids()).toBe(total);
		expect(await ledgerSum(ann, "market.auction.outbid")).toEqual({
			count: 1,
			sum: 100,
		});
		expect(await noticesOf(ann, "market.auction.outbid")).toBe(1);
		expect(await auctionOf(id)).toMatchObject({
			bidCount: 2,
			bidderCount: 2,
			currentBid: 300,
			leader: 2,
		});
	});

	test("the leader who raises pays only the difference and keeps their number", async () => {
		const { id } = await runningAuction();
		const ann = await makeUser("ann", 1000);
		await placeBid(ann, id, 400);
		await placeBid(ann, id, 700);
		expect(await creditsOf(ann)).toBe(300);
		expect(await noticesOf(ann, "market.auction.outbid")).toBe(0);
		expect(await auctionOf(id)).toMatchObject({ bidderCount: 1, leader: 1 });
	});

	test("the same bid sent again changes nothing", async () => {
		const { id } = await runningAuction();
		const ann = await makeUser("ann", 1000);
		await placeBid(ann, id, 400);
		const again = await placeBid(ann, id, 400);
		expect(again.bidCount).toBe(1);
		expect(await creditsOf(ann)).toBe(600);
		expect(await MarketAuctionBidModel.countDocuments()).toBe(1);
	});

	test("a bid needs the next step and the credits for it", async () => {
		const { id } = await runningAuction();
		const ann = await makeUser("ann", 1000);
		const poor = await makeUser("poor", 499);
		await expect(placeBid(ann, id, 99)).rejects.toMatchObject({
			code: "BID_TOO_LOW",
			details: { minimum: 100 },
		});
		await placeBid(ann, id, 400);
		await expect(placeBid(poor, id, 419)).rejects.toMatchObject({
			code: "BID_TOO_LOW",
			details: { minimum: 420 },
		});
		await expect(placeBid(poor, id, 500)).rejects.toMatchObject({
			code: "INSUFFICIENT_FUNDS",
		});
		expect(await creditsOf(poor)).toBe(499);
		expect(await creditsOf(ann)).toBe(600);
		expect(await auctionOf(id)).toMatchObject({ bidCount: 1, currentBid: 400 });
	});

	test("two bids at once: one counts, the other is too low, nothing is lost", async () => {
		const { id } = await runningAuction();
		const players = await Promise.all(
			Array.from({ length: 6 }, (_, n) => makeUser(`p${n}`, 1000))
		);
		const total = await creditsWithBids();
		const results = await Promise.allSettled(
			players.map((player) => placeBid(player, id, 500))
		);
		expect(fulfilled(results)).toHaveLength(1);
		expect(rejectedCodes(results)).toEqual(new Array(5).fill("BID_TOO_LOW"));
		const left = await Promise.all(players.map(creditsOf));
		expect(left.sort((a, b) => a - b)).toEqual([
			500,
			...new Array(5).fill(1000),
		]);
		expect(await creditsWithBids()).toBe(total);
		expect(await auctionOf(id)).toMatchObject({ bidCount: 1, currentBid: 500 });
	});

	test("one balance never pays two bids at once", async () => {
		const first = await runningAuction();
		const second = await runningAuction();
		const ann = await makeUser("ann", 500);
		const results = await Promise.allSettled([
			placeBid(ann, first.id, 500),
			placeBid(ann, second.id, 500),
		]);
		expect(fulfilled(results)).toHaveLength(1);
		expect(rejectedCodes(results)).toEqual(["INSUFFICIENT_FUNDS"]);
		expect(await creditsOf(ann)).toBe(0);
	});

	test("the seller cannot bid on their own item", async () => {
		const { id, seller } = await runningAuction();
		await expect(placeBid(seller, id, 100)).rejects.toMatchObject({
			code: "OWN_AUCTION",
			status: 403,
		});
	});

	test("a second account of the seller cannot bid, and is not told why", async () => {
		const { id, seller } = await runningAuction();
		const twin = await makeUser("twin", 1000);
		const ann = await makeUser("ann", 1000);
		const now = Date.now();
		// Signed in long ago and used today: it counts like a new sign-in.
		const signIn = ({ userId }: typeof seller, ipAddress: string) => ({
			createdAt: new Date(now - 60 * 24 * HOUR_MS),
			expiresAt: new Date(now + HOUR_MS),
			ipAddress,
			token: String(userId),
			updatedAt: new Date(now),
			userId: new mongoose.Types.ObjectId(String(userId)),
		});
		await SessionModel.collection.insertMany([
			signIn(seller, "203.0.113.7"),
			signIn(twin, "203.0.113.7"),
			signIn(ann, "203.0.113.8"),
		]);
		await expect(placeBid(twin, id, 99)).rejects.toMatchObject({
			code: "BID_TOO_LOW",
		});
		await expect(placeBid(twin, id, 100)).rejects.toMatchObject({
			code: "BID_REFUSED",
			message: "You cannot bid on this auction.",
			status: 403,
		});
		expect(await creditsOf(twin)).toBe(1000);
		await placeBid(ann, id, 100);
		expect(await auctionOf(id)).toMatchObject({ bidCount: 1, currentBid: 100 });
	});

	test("an account that is being deleted neither bids nor starts one", async () => {
		const { id, item } = await runningAuction();
		const ann = await makeUser("ann", 1000);
		const row = await giveItem(ann, item._id);
		const request = await AccountDeletionModel.create({
			keepUntil: new Date(Date.now() + 24 * HOUR_MS),
			runAfter: new Date(),
			status: "running",
			userId: ann.userId,
		});
		const start = () =>
			startAuction(ann, {
				buyout: null,
				durationMs: 24 * HOUR_MS,
				inventoryItemId: row._id,
				startPrice: 100,
			});
		const refused = { code: "DELETION_STARTED", status: 409 };
		await expect(placeBid(ann, id, 100)).rejects.toMatchObject(refused);
		await expect(start()).rejects.toMatchObject(refused);
		expect(await creditsOf(ann)).toBe(1000);
		expect(await copiesOf(ann, item._id)).toBe(1);
		// The run was put off: both work again.
		await AccountDeletionModel.updateOne(
			{ _id: request._id },
			{ $set: { status: "pending" } }
		);
		await placeBid(ann, id, 100);
		await start();
		expect(await copiesOf(ann, item._id)).toBe(0);
	});

	test("staff take the item off the Marketplace: no more bids", async () => {
		const { id, item } = await runningAuction();
		const ann = await makeUser("ann", 1000);
		await StoreItemModel.updateOne(
			{ _id: item._id },
			{ $set: { isMarketable: false } }
		);
		await expect(placeBid(ann, id, 100)).rejects.toMatchObject({
			code: "NOT_TRADABLE",
		});
		expect(await creditsOf(ann)).toBe(1000);
	});

	test("a late bid moves the end, an early one does not", async () => {
		const { auction, id } = await runningAuction();
		const ann = await makeUser("ann", 1000);
		const bob = await makeUser("bob", 1000);
		await placeBid(ann, id, 100);
		expect((await auctionOf(id)).endsAt).toEqual(auction.endsAt);
		const late = new Date(auction.endsAt.getTime() - 1000);
		await placeBid(bob, id, 200, () => late);
		const moved = new Date(late.getTime() + extensionMs);
		expect(await auctionOf(id)).toMatchObject({ endsAt: moved, extensions: 1 });
		const newest = await MarketAuctionBidModel.findOne({ seq: 2 }).lean();
		expect(newest?.extendedTo).toEqual(moved);
	});

	test('a bid at "buy now" wins at once and costs no more than that', async () => {
		const { id, item, seller } = await runningAuction({ buyout: 1500 });
		const ann = await makeUser("ann", 5000);
		const bob = await makeUser("bob", 5000);
		await placeBid(ann, id, 1000);
		const sold = await placeBid(bob, id, 1900);
		expect(sold.status).toBe("sold");
		expect(await creditsOf(bob)).toBe(3500);
		expect(await creditsOf(ann)).toBe(5000);
		expect(await creditsOf(seller)).toBe(1500);
		expect(await copiesOf(bob, item._id)).toBe(1);
		await expect(placeBid(ann, id, 1900)).rejects.toMatchObject({
			code: "AUCTION_ENDED",
		});
	});

	test('without "buy now" a bid at the price cap wins at once', async () => {
		const { id, item } = await runningAuction();
		const ann = await makeUser("ann", 5000);
		const sold = await placeBid(ann, id, 4000);
		expect(sold).toMatchObject({ currentBid: 2000, status: "sold" });
		expect(await creditsOf(ann)).toBe(3000);
		expect(await copiesOf(ann, item._id)).toBe(1);
	});

	test("two players buy out at once: one gets it, the other keeps their credits", async () => {
		const { id, item, seller } = await runningAuction({ buyout: 1500 });
		const ann = await makeUser("ann", 1500);
		const bob = await makeUser("bob", 1500);
		const results = await Promise.allSettled([
			placeBid(ann, id, 1500),
			placeBid(bob, id, 1500),
		]);
		expect(rejectedCodes(results)).toEqual(["AUCTION_ENDED"]);
		expect(await creditsOf(seller)).toBe(1500);
		expect((await creditsOf(ann)) + (await creditsOf(bob))).toBe(1500);
		expect(await InventoryItemModel.countDocuments({ itemId: item._id })).toBe(
			1
		);
	});
});

describe("cancelling", () => {
	test("without a bid the item returns; a second cancel moves nothing", async () => {
		const { id, item, seller } = await runningAuction();
		const first = await cancelAuction(seller, id);
		const second = await cancelAuction(seller, id);
		expect([first.status, second.status]).toEqual(["cancelled", "cancelled"]);
		expect(await copiesOf(seller, item._id)).toBe(1);
		const ann = await makeUser("ann", 1000);
		await expect(placeBid(ann, id, 100)).rejects.toMatchObject({
			code: "AUCTION_ENDED",
		});
	});

	test("not with a bid, not after the end, and only by the seller", async () => {
		const { id, item, seller } = await runningAuction();
		const ann = await makeUser("ann", 1000);
		await expect(cancelAuction(ann, id)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		await placeBid(ann, id, 100);
		await expect(cancelAuction(seller, id)).rejects.toMatchObject({
			code: "HAS_BIDS",
		});
		await endAt(id, new Date(Date.now() - 1));
		await expect(cancelAuction(seller, id)).rejects.toMatchObject({
			code: "AUCTION_ENDED",
		});
		expect(await copiesOf(seller, item._id)).toBe(0);
		expect(await creditsOf(ann)).toBe(900);
	});

	test("a cancel and a first bid at once: only one of them happens", async () => {
		const { id, item, seller } = await runningAuction();
		const ann = await makeUser("ann", 1000);
		const total = await creditsWithBids();
		const results = await Promise.allSettled([
			cancelAuction(seller, id),
			placeBid(ann, id, 100),
		]);
		expect(fulfilled(results)).toHaveLength(1);
		expect(await creditsWithBids()).toBe(total);
		expect(await copiesWithHeld(item._id)).toBe(1);
		const cancelled = (await auctionOf(id)).status === "cancelled";
		expect(await creditsOf(ann)).toBe(cancelled ? 1000 : 900);
	});
});

describe("what players see", () => {
	test("bidders are numbers; only the two sides see the winner", async () => {
		const { id, seller } = await runningAuction({ buyout: 1500 });
		const ann = await makeUser("ann", 5000);
		const bob = await makeUser("bob", 5000);
		await placeBid(ann, id, 200);
		const open = await auctionDetail(id, ann.userId);
		expect(open.viewer).toEqual({ isSeller: false, leading: true, myBid: 200 });
		expect(open.bids).toMatchObject([{ amount: 200, bidder: 1, mine: true }]);
		await placeBid(bob, id, 1500);
		const guest = await auctionDetail(id, null);
		expect(guest.viewer).toBeNull();
		expect(guest.winner).toBeNull();
		expect(guest.bids.map((b) => [b.bidder, b.mine])).toEqual([
			[2, false],
			[1, false],
		]);
		expect(JSON.stringify(guest)).not.toContain(String(bob.userId));
		const sold = await auctionOf(id);
		expect((await auctionView(sold, ann.userId)).winner).toBeNull();
		expect((await auctionView(sold, seller.userId)).winner?.name).toBe("bob");
		expect((await auctionView(sold, bob.userId)).winner?.name).toBe("bob");
	});

	test("the list has running auctions, plus the viewer's own ended ones", async () => {
		const running = await runningAuction();
		const ended = await runningAuction();
		const ann = await makeUser("ann", 1000);
		await placeBid(ann, running.id, 100);
		await cancelAuction(ended.seller, ended.id);
		const ids = async (viewer: typeof ann | null) =>
			(await listAuctions(viewer?.userId ?? null)).auctions.map((a) => a.id);
		expect(await ids(null)).toEqual([String(running.id)]);
		expect(await ids(ended.seller)).toEqual([
			String(running.id),
			String(ended.id),
		]);
		const mine = await listAuctions(ann.userId);
		expect(mine.running).toBe(1);
		expect(mine.auctions[0]?.viewer?.myBid).toBe(100);
	});

	test("an auction that does not exist", async () => {
		await expect(
			auctionDetail(new mongoose.Types.ObjectId(), null)
		).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
	});
});
