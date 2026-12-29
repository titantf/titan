// Marketplace player listings, the writes (legacy store_market: list_item.php,
// buy_market_item.php, remove_listing.php). The reads are in
// ./listing-views.ts, "Trade for it" in ./listing-trade.ts. Items leave and
// come back through the item gateway (moveToMarket / moveFromMarket), which
// records every hop in the item history.
import {
	InventoryItemModel,
	MarketListingModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";
import { debit } from "@hype/db/lib/wallet";
import { Effect } from "effect";

import { fromPromise, tryFromPromise, trySync } from "../../lib/effect/promise";
import { runPromise } from "../../lib/effect/runtime";
import { now, transaction } from "../../lib/effect/services";
import { emailListingSold } from "../email/triggers";
import {
	moveFromMarket,
	moveToMarket,
	pruneLoadout,
	shownLevel,
} from "../inventory";
import { brokenMessage, ITEM_BROKEN, isBroken } from "../inventory/broken";
import {
	ITEM_WRAPPED,
	isWrapped,
	NOT_WRAPPED,
	wrappedMessage,
} from "../inventory/wrapped";

import {
	type Actor,
	asCopy,
	copyLabel,
	dollars,
	type Id,
	isInsufficientFunds,
	isMarketError,
	itemLabel,
	marketFail,
	notifyEffect,
	type Session,
	toItemView,
	toObjectId,
} from "./common";
import { validateWants, type WantInput } from "./item-trades";
import { boughtCopyId, listingCopies } from "./listing-copies";
import { type ListingLean, listedItemEffect } from "./listing-views";
import { referencePrice, validateListingPrice } from "./price-cap";
import { assertWearAsSeen } from "./sale-wear";
import {
	afterItemWrite,
	clearItemCaches,
	paySeller,
	recordSale,
} from "./settlement";
import { assertShelfFreeEffect } from "./shelves";
import { assertItemMarketable, assertMarketable } from "./tradable";
import { transferAllowedEffect } from "./transfer-guard";

export {
	type ListingKind,
	type ListingLean,
	listingOverview,
	listingOverviewEffect,
	listingsForItem,
	listingsForItemEffect,
	listingsOfUser,
	listingsOfUserEffect,
	OVERVIEW_TTL_MS,
	resolveStoreItem,
	resolveStoreItemEffect,
} from "./listing-views";
export { validateListingPrice } from "./price-cap";

/**
 * Listing writes drop the cached overview and the cached reads of the items
 * once they settle (a sale changes the summary, the chart and the sales),
 * also on failure or interruption.
 */
const afterWriteEffect = Effect.ensuring(
	Effect.sync(() => clearItemCaches(null))
);

/** `afterWriteEffect` for listing writes that are promise code (./listing-trade.ts). */
export function afterWrite<T>(write: Promise<T>): Promise<T> {
	return afterItemWrite(write, () => null);
}

/** Promise code that rejects with a `MarketError` as a typed failure. */
const marketCall = <A>(evaluate: () => PromiseLike<A>) =>
	tryFromPromise(evaluate, isMarketError);

/**
 * The terms of a new listing: the wanted items when it sells for items, and
 * the price check. Selling for items: the 2× cap applies to the credits on
 * top only, and there may be none.
 */
function listingTerms(
	def: Parameters<typeof referencePrice>[0] & { _id: Id },
	priceCents: number,
	wants: WantInput[],
	session: Session
) {
	return Effect.gen(function* () {
		const forItems = wants.length > 0;
		const stored = forItems
			? yield* marketCall(() => validateWants(wants, def._id, session))
			: undefined;
		if (!forItems || priceCents !== 0) {
			const shopPrice = yield* marketCall(() => referencePrice(def, session));
			yield* trySync(
				() => validateListingPrice(priceCents, shopPrice),
				isMarketError
			);
		}
		return stored;
	});
}

/**
 * Every listing bumps the seller's own counter (`listingWrites`), so a burst
 * of listings by one seller conflicts on one document: more retries than the
 * default 5, as for event RSVPs.
 */
const LISTING_TX = { maxRetries: 30 };

/** Why a copy cannot be listed: broken, a favourite, or a wrapped present. */
export function listRefusal(inv: {
	favourite?: boolean | null;
	weapon?: object | null;
	wrap?: unknown;
}) {
	if (isBroken(inv)) {
		return { code: ITEM_BROKEN, message: brokenMessage("listed") };
	}
	if (inv.favourite) {
		return {
			code: "FAVOURITE",
			message: "Favourited items cannot be listed. Unfavourite it first.",
		};
	}
	if (isWrapped(inv)) {
		return { code: ITEM_WRAPPED, message: wrappedMessage("listed") };
	}
	return null;
}

/**
 * list_item.php: move an inventory item onto the Marketplace, for a credit
 * price or (with `wants`) for items, with `priceCents` as credits on top.
 */
export const createListingEffect = Effect.fn("market.createListing")(function* (
	actor: Actor,
	inventoryItemId: Id,
	priceCents: number,
	wants: WantInput[] = [],
	outer?: Session
) {
	return yield* transaction(
		(session) =>
			Effect.gen(function* () {
				const inv = yield* fromPromise(() =>
					InventoryItemModel.findOne(
						{ _id: toObjectId(inventoryItemId), userId: actor.userId },
						null,
						{ session }
					).lean()
				);
				if (!inv) {
					return yield* marketFail(
						404,
						"NOT_FOUND",
						"That item is not in your inventory."
					);
				}
				yield* transferAllowedEffect({ actor, kind: "market", session });
				const refused = listRefusal(inv);
				if (refused) {
					return yield* marketFail(409, refused.code, refused.message);
				}
				const def = yield* fromPromise(() =>
					StoreItemModel.findById(inv.itemId, null, { session }).lean()
				);
				if (!def) {
					return yield* marketFail(404, "NOT_FOUND", "Unknown item.");
				}
				// Earned and season Flair never reaches the Marketplace.
				yield* trySync(() => assertMarketable(def), isMarketError);
				const stored = yield* listingTerms(def, priceCents, wants, session);
				// Every active listing uses a shelf of the seller's stall.
				yield* assertShelfFreeEffect(actor, session);
				// Conditional delete (through the item gateway, which records the
				// listing in the item history): only succeeds once even under
				// concurrent requests. The snapshot carries the copy's own data.
				const listingId = new mongoose.Types.ObjectId();
				const moved = yield* fromPromise(() =>
					moveToMarket(
						{
							_id: inv._id,
							favourite: { $ne: true },
							userId: actor.userId,
							...NOT_WRAPPED,
						},
						{ id: listingId, price: priceCents },
						session
					)
				);
				if (!moved) {
					return yield* marketFail(
						409,
						"CONFLICT",
						"That item is no longer available."
					);
				}
				// Listed items leave the inventory: unequip the last copy.
				yield* fromPromise(() =>
					pruneLoadout(actor.userId, { itemIds: [moved.row.itemId], session })
				);
				yield* fromPromise(() =>
					MarketListingModel.create(
						[
							{
								_id: listingId,
								...(stored ? { forItems: true, wants: stored } : {}),
								itemId: def._id,
								price: priceCents,
								sellerId: actor.userId,
								sellerSteamId: actor.steamId ?? undefined,
								snapshot: moved.snapshot,
							},
						],
						{ session }
					)
				);
				const copies = yield* fromPromise(() =>
					listingCopies([listingId], actor.userId, session)
				);
				const view = toItemView(def);
				const item = asCopy(view, copies.get(String(listingId))) ?? view;
				const asking = stored
					? `${stored.reduce((sum, w) => sum + w.quantity, 0)} items${priceCents > 0 ? ` and ${dollars(priceCents)}` : ""}`
					: dollars(priceCents);
				return {
					id: String(listingId),
					item,
					message: `${item.quality} ${item.name} was successfully listed on the Market for ${asking}.`,
					price: priceCents,
				};
			}),
		{ ...LISTING_TX, session: outer }
	);
}, afterWriteEffect);

export const createListing = (
	actor: Actor,
	inventoryItemId: Id,
	priceCents: number,
	wants: WantInput[] = []
) => runPromise(createListingEffect(actor, inventoryItemId, priceCents, wants));

/** How long a repeated buy of a listing the caller just bought reports success. */
const OWN_PURCHASE_WINDOW_MS = 15 * 60 * 1000;

/**
 * The caller bought this listing moments ago (a retry whose first response
 * was lost): the purchase view instead of "purchased by someone else".
 */
export const ownRecentPurchaseEffect = Effect.fnUntraced(function* (
	listingId: Id,
	actor: Actor,
	session: Session
) {
	const at = yield* now;
	const listing = yield* fromPromise(() =>
		MarketListingModel.findOne(
			{
				_id: toObjectId(listingId),
				buyerId: actor.userId,
				closedAt: { $gte: new Date(at.getTime() - OWN_PURCHASE_WINDOW_MS) },
				status: "sold",
			},
			null,
			{ session }
		).lean<ListingLean>()
	);
	if (!listing) {
		return null;
	}
	const item = yield* listedItemEffect(listing, actor.userId, session);
	return {
		copyId: yield* fromPromise(() =>
			boughtCopyId(listing, actor.userId, session)
		),
		item,
		label: itemLabel(item),
		// The same answer as the first response, level included (#852).
		level: shownLevel(listing.snapshot?.level, item?.type),
		price: listing.price,
	};
});

export const ownRecentPurchase = (
	listingId: Id,
	actor: Actor,
	session: Session
) => runPromise(ownRecentPurchaseEffect(listingId, actor, session));

/** buy_market_item.php: buy a listing with credits, pay the seller. */
export const buyListingEffect = Effect.fn("market.buyListing")(function* (
	actor: Actor,
	listingId: Id,
	seenWear?: number
) {
	const result = yield* transaction((session) =>
		Effect.gen(function* () {
			const at = yield* now;
			const listing = yield* fromPromise(() =>
				MarketListingModel.findOneAndUpdate(
					{ _id: toObjectId(listingId), status: "active" },
					{ $set: { buyerId: actor.userId, closedAt: at, status: "sold" } },
					{ returnDocument: "before", session }
				).lean<ListingLean>()
			);
			if (!listing) {
				const own = yield* ownRecentPurchaseEffect(listingId, actor, session);
				if (own) {
					return { sale: null, view: own };
				}
				return yield* marketFail(
					409,
					"SOLD",
					"This listing is gone: someone else bought it, or the seller removed it."
				);
			}
			if (String(listing.sellerId) === String(actor.userId)) {
				return yield* marketFail(
					409,
					"OWN_LISTING",
					"You cannot buy your own listing. Remove it instead."
				);
			}
			if (listing.forItems) {
				// A credit buy must never take a listing that asks for items.
				return yield* marketFail(
					409,
					"ITEMS_REQUIRED",
					"This listing asks for items. Use Trade for it."
				);
			}
			yield* trySync(() => assertWearAsSeen(listing, seenWear), isMarketError);
			// A listing made before a ban sells nothing after it.
			yield* transferAllowedEffect({
				actor,
				creditsFrom: [actor],
				givers: [{ steamId: listing.sellerSteamId, userId: listing.sellerId }],
				kind: "market",
				now: at,
				session,
			});
			yield* marketCall(() => assertItemMarketable(listing.itemId, session));
			// Debit before credit: the buyer pays, then the seller is paid
			// through the one payout function (the same two ledger rows as
			// before: -price "to" the seller, +price "from" the buyer).
			const ref = { id: listing._id, type: "MarketListing" };
			yield* tryFromPromise(
				() =>
					debit(actor.userId, "credits", listing.price, {
						meta: { to: String(listing.sellerId) },
						reason: "market.listing.buy",
						ref,
						session,
					}),
				isInsufficientFunds
			);
			const { fee, net } = yield* fromPromise(() =>
				paySeller(listing.sellerId, listing.price, {
					meta: { from: String(actor.userId) },
					reason: "market.listing.buy",
					ref,
					session,
				})
			);
			const copyId = String(
				yield* fromPromise(() =>
					moveFromMarket(listing, actor, "sold", session)
				)
			);
			// The sale row commits with the purchase, or not at all.
			yield* fromPromise(() =>
				recordSale(
					{
						buyerId: actor.userId,
						fee,
						itemId: listing.itemId,
						listingId: listing._id,
						price: listing.price,
						sellerId: listing.sellerId,
						soldAt: at,
						source: "listing",
					},
					session
				)
			);
			const item = yield* listedItemEffect(listing, actor.userId, session);
			const label = itemLabel(item);
			yield* notifyEffect(
				[
					{
						category: "market",
						message: `Your ${copyLabel(item)} on the Market has been sold to ${actor.name}. Your account has been credited ${dollars(net)}.`,
						payload: {
							href: `/market/${String(listing.itemId)}`,
							listingId: String(listing._id),
						},
						recipientId: listing.sellerId,
						title: "Item Sold on the Market",
						type: "market.listing.sold",
					},
				],
				session
			);
			const sale = {
				feeCents: fee,
				item,
				itemLabel: label,
				listingId: listing._id,
				netCents: net,
				priceCents: listing.price,
				sellerId: listing.sellerId,
				soldAt: at,
			};
			// The copy keeps the level it rolled when it was made (#852).
			const level = shownLevel(listing.snapshot?.level, item?.type);
			const view = { copyId, item, label, level, price: listing.price };
			return { sale, view };
		})
	);
	// Committed, and bought by this request (not a retry of an earlier buy).
	if (result.sale) {
		emailListingSold(result.sale);
	}
	return result.view;
}, afterWriteEffect);

export const buyListing = (actor: Actor, listingId: Id, seenWear?: number) =>
	runPromise(buyListingEffect(actor, listingId, seenWear));

/** Removing a listing that ended while its page was open (#2963). */
const ALREADY_SOLD = "Too late to remove it: this item was just sold.";
const ALREADY_GONE = "This listing is already gone.";

/** remove_listing.php: the seller cancels a listing; the item returns to their inventory. */
export const removeListingEffect = Effect.fn("market.removeListing")(function* (
	actor: Actor,
	listingId: Id
) {
	return yield* transaction((session) =>
		Effect.gen(function* () {
			const at = yield* now;
			const listing = yield* fromPromise(() =>
				MarketListingModel.findOneAndUpdate(
					// Ownership enforced in the filter (legacy IDOR fixed).
					{
						_id: toObjectId(listingId),
						sellerId: actor.userId,
						status: "active",
					},
					{ $set: { closedAt: at, status: "removed" } },
					{ returnDocument: "before", session }
				).lean<ListingLean>()
			);
			if (!listing) {
				const sold = yield* fromPromise(() =>
					MarketListingModel.exists({
						_id: toObjectId(listingId),
						sellerId: actor.userId,
						status: "sold",
					}).session(session)
				);
				if (sold) {
					return yield* marketFail(409, "SOLD", ALREADY_SOLD);
				}
				return yield* marketFail(404, "NOT_FOUND", ALREADY_GONE);
			}
			yield* fromPromise(() =>
				moveFromMarket(listing, actor, "unlisted", session)
			);
			const item = yield* listedItemEffect(listing, actor.userId, session);
			return { item, label: itemLabel(item) };
		})
	);
}, afterWriteEffect);

export const removeListing = (actor: Actor, listingId: Id) =>
	runPromise(removeListingEffect(actor, listingId));
