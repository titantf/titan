// The switches of a store item (#530): `isMarketable`, `isTradable` and
// `isGiftable` refuse exactly their own way out, a missing switch allows, and
// what is already in a listing, an offer or a game can be taken back.
// Requires the local replica set: bun test apps/server/src/services/market
import { beforeEach, describe, expect, test } from "bun:test";
import { PETS_PUBLIC } from "@hype/contracts/pets";
import {
	InventoryItemModel,
	mongoose,
	StoreItemModel,
	TradeOfferModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	boxableRows,
	holdItems,
	releaseHeldItems,
	stakeableRows,
} from "../inventory";
import { wrapInParcel } from "../inventory/item-gateway-parcel";
import { clearCache } from "../stats/cache";
import { browseIndex } from "./browse-index";
import { itemViewerState } from "./buy-order-views";
import { type Actor, type Id, loadItemViews } from "./common";
import { moveRefusals, stoppedListing, stoppedPostItem } from "./item-refusals";
import { listingOverview, listingsForItem } from "./listing-views";
import { buyListing, createListing, removeListing } from "./listings";
import {
	balanceOf,
	giveItem,
	makeItem,
	makeTrader,
	offerInput,
	setupMarketDatabase,
} from "./market.fixtures";
import {
	buyMysterybox,
	cancelMysterybox,
	createMysterybox,
} from "./mysteryboxes";
import {
	flagBlockReason,
	giftBlockReason,
	handOverMove,
	holdMove,
} from "./tradable";
import { getOrCreateSecret, tradeInventory } from "./trade-partner";
import { acceptOffer, cancelOffer, declineOffer, sendOffer } from "./trades";
import { searchWantable } from "./want-catalog";

setupMarketDatabase();
// The pickers keep the refused ids for a minute.
beforeEach(() => clearCache());

type Flag = "isGiftable" | "isMarketable" | "isTradable";

const setFlag = (itemId: Id, flag: Flag, value: boolean) =>
	StoreItemModel.updateOne({ _id: itemId }, { $set: { [flag]: value } });

const owns = async (actor: Actor, copyId: Id) =>
	(await InventoryItemModel.exists({ _id: copyId, userId: actor.userId })) !==
	null;

const refuses = (call: Promise<unknown>) =>
	expect(call).rejects.toMatchObject({ code: "NOT_TRADABLE" });

const MONEY_GIFT =
	"Gift cards, Titan+ passes, EXP packs and refund tickets cannot be given.";

/** Make the item a gift card. */
const makeGiftCard = (itemId: Id) =>
	StoreItemModel.updateOne(
		{ _id: itemId },
		{ $set: { function: "Item_Gift25" } }
	);

const holdRef = (refType: string) => ({
	refId: new mongoose.Types.ObjectId(),
	refType,
});

describe("the switches, without a database", () => {
	test("only `false` refuses; missing and null allow", () => {
		expect(flagBlockReason({}, "trade")).toBeNull();
		expect(flagBlockReason({ isTradable: null }, "trade")).toBeNull();
		expect(flagBlockReason({ isTradable: true }, "trade")).toBeNull();
		expect(flagBlockReason({ isTradable: false }, "trade")).toBe(
			"This item cannot be traded."
		);
	});

	test("each switch closes its own way out", () => {
		expect(moveRefusals({})).toBeUndefined();
		expect(moveRefusals({ isMarketable: false })).toEqual({
			market: "This item cannot be sold on the Market.",
		});
		expect(moveRefusals({ isGiftable: false, isTradable: false })).toEqual({
			gift: "This item cannot be given.",
			trade: "This item cannot be traded.",
		});
		expect(giftBlockReason({ isGiftable: false })).toBe(
			"This item cannot be given."
		);
		expect(giftBlockReason({ isTradable: false })).toBeNull();
	});

	test("what stands in for money is only refused as a gift (#2019)", () => {
		for (const fn of ["Item_Gift25", "Item_EXPPack500", "Item_Refund"]) {
			expect(moveRefusals({ function: fn })).toEqual({ gift: MONEY_GIFT });
		}
		expect(moveRefusals({ function: "Item_Giftapult" })).toBeUndefined();
	});

	test("a hand-over and a hold know which switch applies", () => {
		expect(handOverMove({ event: "traded" })).toBe("trade");
		expect(handOverMove({ event: "sold" })).toBe("market");
		expect(handOverMove({ event: "traded", origin: {} })).toBe("gift");
		expect(holdMove("Mysterybox")).toBe("market");
		expect(holdMove("Auction")).toBe("market");
		expect(holdMove("Coinflip")).toBe("trade");
	});
});

describe("what is still open of a switched-off item (#2019)", () => {
	const refused = (def: Parameters<typeof moveRefusals>[0]) =>
		moveRefusals(def);

	test("the line names the trade before the sale", () => {
		const both = refused({ isMarketable: false, isTradable: false });
		expect(stoppedListing(both)).toBe("This item can't be traded any more.");
		expect(stoppedListing(refused({ isMarketable: false }))).toBe(
			"This item can't be sold on the Market any more."
		);
		const noTrade = refused({ isTradable: false });
		expect(stoppedListing(noTrade)).toBeUndefined();
		expect(stoppedListing(noTrade, true)).toBe(stoppedPostItem(noTrade));
		expect(stoppedPostItem(refused({ isMarketable: false }))).toBeUndefined();
	});

	test("its listing says so and leaves the lists; the seller keeps it", async () => {
		const seller = await makeTrader("seller");
		const buyer = await makeTrader("buyer", { credits: 1000 });
		const item = await makeItem();
		const copy = await giveItem(seller, item._id);
		await createListing(seller, copy._id, 500);
		const seen = async () => {
			clearCache();
			const [index, overview, { items }] = await Promise.all([
				browseIndex(),
				listingOverview(),
				listingsForItem(item._id, undefined, 5, { viewerId: buyer.userId }),
			]);
			const [listing] = items;
			return {
				canBuy: listing?.viewerCanFulfil,
				inLists: [index.length, overview.length],
				stopped: listing?.stopped,
			};
		};
		expect(await seen()).toEqual({
			canBuy: true,
			inLists: [1, 1],
			stopped: undefined,
		});
		await setFlag(item._id, "isMarketable", false);
		await setFlag(item._id, "isTradable", false);
		expect(await seen()).toEqual({
			canBuy: false,
			inLists: [0, 0],
			stopped: "This item can't be traded any more.",
		});
	});
});

describe("the Marketplace asks isMarketable", () => {
	test("a new item without switches can be listed", async () => {
		const seller = await makeTrader("seller");
		const item = await makeItem();
		await StoreItemModel.collection.updateOne(
			{ _id: item._id },
			{ $unset: { isGiftable: "", isMarketable: "", isTradable: "" } }
		);
		const copy = await giveItem(seller, item._id);
		expect((await createListing(seller, copy._id, 500)).price).toBe(500);
	});

	test("a refused listing keeps the copy", async () => {
		const seller = await makeTrader("seller");
		const item = await makeItem();
		await setFlag(item._id, "isMarketable", false);
		const copy = await giveItem(seller, item._id);
		await refuses(createListing(seller, copy._id, 500));
		expect(await owns(seller, copy._id)).toBe(true);
	});

	test("an open listing cannot be bought any more but can be taken down", async () => {
		const seller = await makeTrader("seller");
		const buyer = await makeTrader("buyer", { credits: 1000 });
		const item = await makeItem();
		const copy = await giveItem(seller, item._id);
		const listing = await createListing(seller, copy._id, 500);
		await setFlag(item._id, "isMarketable", false);
		await refuses(buyListing(buyer, listing.id));
		await removeListing(seller, listing.id);
		expect(
			await InventoryItemModel.countDocuments({
				itemId: item._id,
				userId: seller.userId,
			})
		).toBe(1);
	});

	test("nor can an open bundle with one such item (#4814)", async () => {
		const seller = await makeTrader("seller");
		const buyer = await makeTrader("buyer", { credits: 1000 });
		const [fine, stopped] = await Promise.all([makeItem(), makeItem()]);
		const copies = await Promise.all([
			giveItem(seller, fine._id),
			giveItem(seller, stopped._id),
		]);
		const { id } = await createMysterybox(seller, {
			itemIds: copies.map((copy) => String(copy._id)),
			message: "",
			name: "Box",
			priceCents: 500,
		});
		await setFlag(stopped._id, "isMarketable", false);
		await refuses(buyMysterybox(buyer, id));
		expect((await balanceOf(buyer)).credits).toBe(1000);
		expect((await balanceOf(seller)).credits).toBe(0);
		// Still open, so the seller can take the items back.
		await cancelMysterybox(seller, id);
		const back = await Promise.all(copies.map((c) => owns(seller, c._id)));
		expect(back).toEqual([true, true]);
	});
});

describe("trade offers ask isTradable, gifts isGiftable", () => {
	async function pair() {
		const alice = await makeTrader("alice");
		const bob = await makeTrader("bob");
		const [a, b] = await Promise.all([makeItem(), makeItem()]);
		const mine = await giveItem(alice, a._id);
		const theirs = await giveItem(bob, b._id);
		const secret = await getOrCreateSecret(bob.userId);
		const offer = (over: Parameters<typeof offerInput>[2] = {}) =>
			sendOffer(
				alice,
				offerInput(bob, secret, {
					myItems: [String(mine._id)],
					theirItems: [String(theirs._id)],
					...over,
				})
			);
		return { a, alice, b, bob, mine, offer, theirs };
	}

	test("an offer is refused for an item on either side", async () => {
		const { a, b, offer } = await pair();
		await setFlag(a._id, "isTradable", false);
		await refuses(offer());
		await setFlag(a._id, "isTradable", true);
		await setFlag(b._id, "isTradable", false);
		await refuses(offer());
		expect(await TradeOfferModel.countDocuments({})).toBe(0);
	});

	test("a gift asks isGiftable and not isTradable", async () => {
		const { a, bob, mine, offer } = await pair();
		await setFlag(a._id, "isTradable", false);
		const gift = await offer({ gift: true, theirItems: [] });
		await acceptOffer(bob, gift.id);
		expect(await owns(bob, mine._id)).toBe(true);
	});

	test("an item that cannot be given is refused as a gift", async () => {
		const { a, offer } = await pair();
		await setFlag(a._id, "isGiftable", false);
		await refuses(offer({ gift: true, theirItems: [] }));
		await offer();
	});

	test("a gift card cannot be sent as a gift, only traded (#2019)", async () => {
		const { a, alice, bob, mine, offer } = await pair();
		const gift = { gift: true, theirItems: [] };
		const open = await offer(gift);
		await makeGiftCard(a._id);
		await refuses(offer(gift));
		await refuses(acceptOffer(bob, open.id));
		expect(await owns(alice, mine._id)).toBe(true);
		await cancelOffer(alice, open.id);
		const trade = await offer();
		await acceptOffer(bob, trade.id);
		expect(await owns(bob, mine._id)).toBe(true);
	});

	test("accepting checks again; the offer stays open to cancel or decline", async () => {
		const { a, alice, bob, mine, offer, theirs } = await pair();
		const first = await offer();
		const second = await offer();
		await setFlag(a._id, "isTradable", false);
		await refuses(acceptOffer(bob, first.id));
		expect(await owns(alice, mine._id)).toBe(true);
		expect(await owns(bob, theirs._id)).toBe(true);
		expect((await TradeOfferModel.findById(first.id).lean())?.status).toBe(
			"pending"
		);
		await cancelOffer(alice, first.id);
		await declineOffer(bob, second.id);
	});
});

describe("stakes and parcels", () => {
	test("a game refuses an untradable item, a mystery box an unmarketable one", async () => {
		const player = await makeTrader("player");
		const [bound, unsellable] = await Promise.all([makeItem(), makeItem()]);
		await setFlag(bound._id, "isTradable", false);
		await setFlag(unsellable._id, "isMarketable", false);
		const a = await giveItem(player, bound._id);
		const b = await giveItem(player, unsellable._id);
		const hold = (copyId: Id, refType: string) =>
			withTransaction((session) =>
				holdItems(player.userId, [copyId], holdRef(refType), session)
			);
		await refuses(hold(a._id, "Coinflip"));
		await refuses(hold(a._id, "Giveaway"));
		await refuses(hold(b._id, "Mysterybox"));
		await hold(b._id, "Coinflip");
		await hold(a._id, "Mysterybox");
	});

	test("the pickers leave them out", async () => {
		const player = await makeTrader("player");
		const [bound, unsellable] = await Promise.all([makeItem(), makeItem()]);
		await setFlag(bound._id, "isTradable", false);
		await setFlag(unsellable._id, "isMarketable", false);
		await giveItem(player, bound._id);
		await giveItem(player, unsellable._id);
		const itemsOf = (rows: { itemId: Id }[]) =>
			rows.map((row) => String(row.itemId));
		expect(itemsOf(await stakeableRows(player.userId))).toEqual([
			String(unsellable._id),
		]);
		expect(itemsOf(await boxableRows(player.userId))).toEqual([
			String(bound._id),
		]);
	});

	test("a staked item comes back after its switch was turned off", async () => {
		const player = await makeTrader("player");
		const item = await makeItem();
		const copy = await giveItem(player, item._id);
		const ref = holdRef("Coinflip");
		await withTransaction((session) =>
			holdItems(player.userId, [copy._id], ref, session)
		);
		await setFlag(item._id, "isTradable", false);
		await withTransaction((session) => releaseHeldItems(ref, session));
		expect(
			await InventoryItemModel.countDocuments({
				itemId: item._id,
				userId: player.userId,
			})
		).toBe(1);
	});

	test("a parcel refuses an item that cannot be given", async () => {
		const player = await makeTrader("player");
		const item = await makeItem();
		await setFlag(item._id, "isGiftable", false);
		const copy = await giveItem(player, item._id);
		const ref = { id: new mongoose.Types.ObjectId(), type: "BirthdayGift" };
		await refuses(
			withTransaction((session) =>
				wrapInParcel(player.userId, [copy._id], ref, session)
			)
		);
		expect(await owns(player, copy._id)).toBe(true);
	});
});

describe("a gift card in a parcel", () => {
	test("only a Secret Santa parcel takes it (#1350)", async () => {
		const player = await makeTrader("player");
		const item = await makeItem();
		await makeGiftCard(item._id);
		const copy = await giveItem(player, item._id);
		const wrap = (type: string, move?: "santa") =>
			withTransaction((session) =>
				wrapInParcel(
					player.userId,
					[copy._id],
					{ id: new mongoose.Types.ObjectId(), type },
					session,
					{},
					move
				)
			);
		await refuses(wrap("BirthdayGift"));
		expect(await owns(player, copy._id)).toBe(true);
		expect(await wrap("SecretSantaParcel", "santa")).toHaveLength(1);
	});
});

describe("what the clients see", () => {
	test("the trade window knows that a gift card is no gift (#2019)", async () => {
		const player = await makeTrader("player");
		const item = await makeItem();
		await makeGiftCard(item._id);
		await giveItem(player, item._id);
		const [entry] = await tradeInventory(player.userId);
		expect(entry?.refusals).toEqual({ gift: MONEY_GIFT });
	});

	test("an entry carries the reasons, an ordinary one none", async () => {
		const player = await makeTrader("player");
		const [bound, plain] = await Promise.all([
			makeItem(1000, "Bound"),
			makeItem(1000, "Plain"),
		]);
		await setFlag(bound._id, "isTradable", false);
		await giveItem(player, bound._id);
		await giveItem(player, plain._id);
		const entries = await tradeInventory(player.userId);
		expect(entries.map((e) => e.refusals)).toEqual([
			{ trade: "This item cannot be traded." },
			undefined,
		]);
	});

	test("a listing cannot ask for an untradable item", async () => {
		const seller = await makeTrader("seller");
		const [offered, wanted] = await Promise.all([
			makeItem(1000, "Offered"),
			makeItem(1000, "Wanted"),
		]);
		await setFlag(wanted._id, "isTradable", false);
		const copy = await giveItem(seller, offered._id);
		await refuses(
			createListing(seller, copy._id, 0, [
				{ itemId: String(wanted._id), quantity: 1 },
			])
		);
		expect(await searchWantable("Wanted")).toEqual([]);
	});

	test("nobody can ask for pet food before pets are out", async () => {
		const { _id } = await makeItem(100, "Snack");
		await StoreItemModel.updateOne({ _id }, { $set: { type: "Pet Food" } });
		const found = PETS_PUBLIC ? 1 : 0;
		expect(await searchWantable("Snack")).toHaveLength(found);
	});

	test("an item page offers no copy to sell when the item cannot be sold", async () => {
		const player = await makeTrader("player");
		const item = await makeItem();
		const copy = await giveItem(player, item._id);
		const state = async () => {
			const view = (await loadItemViews([item._id])).get(String(item._id));
			if (!view) {
				throw new Error("no item view");
			}
			return await itemViewerState(player.userId, view);
		};
		expect((await state()).sellInventoryItemId).toBe(String(copy._id));
		await setFlag(item._id, "isMarketable", false);
		expect(await state()).toMatchObject({
			owned: 1,
			sellInventoryItemId: null,
		});
	});
});
