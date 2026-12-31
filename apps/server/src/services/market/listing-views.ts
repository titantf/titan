// Read side of Marketplace listings: the overview, one item's listings and a
// player's own (legacy load_market_listings.php, market.php?id=,
// load_user_listings.php). The writes are in ./listings.ts and
// ./item-trades.ts.
import type {
	ListingGroup,
	Listing as ListingView,
	ListingWant,
} from "@hype/contracts/market";
import { BROWSE_MAX_GROUPS } from "@hype/contracts/market-browse-limits";
import type { CursorPage } from "@hype/contracts/pagination";
import {
	InventoryItemModel,
	MarketListingModel,
	StoreItemModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { cursorPage } from "@hype/db/lib/pagination";
import { getBalances } from "@hype/db/lib/wallet";
import { Effect } from "effect";

import { callback, fromPromise } from "../../lib/effect/promise";
import { runPromise } from "../../lib/effect/runtime";
import { NOT_BROKEN } from "../inventory/broken";
import type { MarkRead } from "../inventory/copy-marks";
import { historyBriefs } from "../inventory/history-briefs";
import { copyViews, listedCopy } from "../inventory/item-copies";
import { NOT_STACK } from "../inventory/old-stack";
import { NOT_WRAPPED } from "../inventory/wrapped";
import { cached } from "../stats/cache";
import { HAS_PRICE } from "./browse-index";
import { topOrderByItem } from "./buy-order-views";
import {
	asCopy,
	cursorFilterEffect,
	datedCursorEffect,
	type Id,
	type ItemView,
	isObjectIdString,
	loadItemViewsEffect,
	loadUserSummariesEffect,
	NO_DATE,
	type ObjectId,
	type Session,
	toItemView,
	toObjectId,
	unknownUser,
} from "./common";
import { loadMoveRefusals, stoppedListing } from "./item-refusals";
import { listingAttributes } from "./listing-attributes";
import { volume24hByItem } from "./sales";

const NUMERIC_RE = /^\d{1,12}$/;

export interface ListingLean {
	_id: ObjectId;
	/** Absent on rows of the legacy import (see createdIsoOf). */
	createdAt?: Date | null;
	forItems?: boolean | null;
	itemId: ObjectId;
	legacyId?: number | string | null;
	price: number;
	sellerId: ObjectId;
	sellerSteamId?: string | null;
	/** The inventory row it was listed from: the copy's own data. */
	snapshot?: (MarkRead & Record<string, unknown>) | null;
	status: string;
	wants?: { itemId: ObjectId; quantity: number }[] | null;
}

/** The listed copy's serial (kept in the snapshot), if it has one yet. */
const serialOf = (d: ListingLean): number | null =>
	typeof d.snapshot?.serial === "number" ? d.snapshot.serial : null;

/** The item of one listing as the copy it sells, for `viewerId`. */
export const listedItemEffect = Effect.fnUntraced(function* (
	listing: ListingLean,
	viewerId: Id,
	session: Session
) {
	const items = yield* loadItemViewsEffect([listing.itemId], session);
	const [copy] = yield* fromPromise(() =>
		copyViews([listedCopy(listing)], viewerId)
	);
	return asCopy(items.get(String(listing.itemId)), copy);
});

export const listedItem = (
	listing: ListingLean,
	viewerId: Id,
	session: Session
): Promise<ItemView | null> =>
	runPromise(listedItemEffect(listing, viewerId, session));

/**
 * What the viewer has: credits and copies of the wanted items. Only copies a
 * trade takes: no broken one, no present (#4273) and no old stack.
 */
const viewerMeans = Effect.fnUntraced(function* (
	viewerId: Id | null | undefined,
	docs: ListingLean[]
) {
	const wanted = docs.flatMap((d) => (d.wants ?? []).map((w) => w.itemId));
	if (!viewerId) {
		return { copies: new Map<string, number>(), credits: 0 };
	}
	const userId = toObjectId(viewerId);
	const [balances, counts] = yield* Effect.all(
		[
			fromPromise(() => getBalances(userId)),
			wanted.length > 0
				? fromPromise(() =>
						InventoryItemModel.aggregate<{ _id: ObjectId; n: number }>([
							{
								$match: {
									...NOT_BROKEN,
									...NOT_STACK,
									...NOT_WRAPPED,
									itemId: { $in: wanted },
									userId,
								},
							},
							{ $group: { _id: "$itemId", n: { $sum: 1 } } },
						])
					)
				: Effect.succeed([]),
		],
		{ concurrency: "unbounded" }
	);
	return {
		copies: new Map(counts.map((c) => [String(c._id), c.n])),
		credits: balances?.credits ?? 0,
	};
});

/** Listing DTOs. `viewerId` fills `viewerHas` and `viewerCanFulfil`. */
export const toListingViewsEffect = Effect.fnUntraced(function* (
	docs: ListingLean[],
	viewerId?: Id | null
) {
	const [items, users, means, briefs, copies, refusals] = yield* Effect.all(
		[
			loadItemViewsEffect(
				docs.flatMap((d) => [d.itemId, ...(d.wants ?? []).map((w) => w.itemId)])
			),
			loadUserSummariesEffect(docs.map((d) => d.sellerId)),
			viewerMeans(viewerId, docs),
			fromPromise(() => historyBriefs(docs.map(serialOf))),
			fromPromise(() => copyViews(docs.map(listedCopy), viewerId ?? null)),
			fromPromise(() => loadMoveRefusals(docs.map((d) => d.itemId))),
		],
		{ concurrency: "unbounded" }
	);
	return docs.map((d, i): ListingView => {
		const wants: ListingWant[] = (d.wants ?? []).flatMap((w) => {
			const item = items.get(String(w.itemId));
			return item
				? [
						{
							have: means.copies.get(String(w.itemId)) ?? 0,
							item,
							quantity: w.quantity,
						},
					]
				: [];
		});
		const own = viewerId ? String(d.sellerId) === String(viewerId) : false;
		const stopped = stoppedListing(
			refusals.get(String(d.itemId)),
			Boolean(d.forItems)
		);
		return {
			attributes: listingAttributes(d.snapshot),
			createdAt: createdIsoOf(d),
			forItems: Boolean(d.forItems),
			history: briefs.get(serialOf(d) ?? 0) ?? null,
			id: String(d._id),
			item: asCopy(items.get(String(d.itemId)), copies[i]),
			legacyId: d.legacyId ?? null,
			price: d.price,
			seller: users.get(String(d.sellerId)) ?? unknownUser(d.sellerId),
			serial: serialOf(d),
			...(stopped ? { stopped } : {}),
			viewerCanFulfil:
				Boolean(viewerId) &&
				!stopped &&
				!own &&
				means.credits >= d.price &&
				wants.length === (d.wants ?? []).length &&
				wants.every((w) => w.have >= w.quantity),
			wants,
		};
	});
});

export const toListingViews = (
	docs: ListingLean[],
	viewerId?: Id | null
): Promise<ListingView[]> => runPromise(toListingViewsEffect(docs, viewerId));

export const OVERVIEW_CACHE_KEY = "market:overview";
/** The overview is viewer-independent: one aggregation per process per TTL. */
export const OVERVIEW_TTL_MS = 15_000;

const readListingOverview = Effect.gen(function* () {
	const groups = yield* fromPromise(() =>
		MarketListingModel.aggregate<{
			_id: ObjectId;
			count: number;
			forItems: number;
			minPrice: number | null;
		}>([
			{ $match: { status: "active", ...HAS_PRICE } },
			{
				$group: {
					_id: "$itemId",
					count: { $sum: 1 },
					forItems: {
						$sum: { $cond: [{ $eq: ["$forItems", true] }, 1, 0] },
					},
					// A listing that asks for items has no credit price ($min skips null).
					minPrice: {
						$min: { $cond: [{ $eq: ["$forItems", true] }, null, "$price"] },
					},
				},
			},
			// The same items as the Marketplace list (./browse-index).
			{ $sort: { count: -1, _id: 1 } },
			{ $limit: BROWSE_MAX_GROUPS },
		])
	);
	const ids = groups.map((g) => g._id);
	const [items, topOrders, volumes, refusals] = yield* Effect.all(
		[
			loadItemViewsEffect(ids),
			fromPromise(() => topOrderByItem(ids)),
			fromPromise(() => volume24hByItem(ids)),
			fromPromise(() => loadMoveRefusals(ids)),
		],
		{ concurrency: "unbounded" }
	);
	return groups.flatMap((g): ListingGroup[] => {
		const item = items.get(String(g._id));
		// Switched off since: nobody can buy what is still listed.
		if (!item || refusals.get(String(g._id))?.market) {
			return [];
		}
		const topOrder = topOrders.get(String(g._id));
		const volume24h = volumes.get(String(g._id));
		return [
			{
				count: g.count,
				...(g.forItems > 0 ? { forItems: g.forItems } : {}),
				item,
				minPrice: g.minPrice ?? 0,
				...(topOrder === undefined ? {} : { topOrder }),
				...(volume24h === undefined ? {} : { volume24h }),
			},
		];
	});
});

/**
 * load_market_listings.php: every item with active listings, count + lowest
 * credit price. Cached for OVERVIEW_TTL_MS (and dropped by listing writes): it
 * groups every active listing.
 */
export const listingOverviewEffect: Effect.Effect<ListingGroup[]> = callback(
	(run) =>
		cached(OVERVIEW_CACHE_KEY, OVERVIEW_TTL_MS, () => run(readListingOverview))
);

export const listingOverview = (): Promise<ListingGroup[]> =>
	runPromise(listingOverviewEffect);

/** Resolve an item reference from the URL: ObjectId or legacy numeric item_id. */
export const resolveStoreItemEffect = Effect.fn("market.resolveStoreItem")(
	function* (ref: string) {
		let filter: Record<string, unknown>;
		if (isObjectIdString(ref)) {
			filter = { _id: toObjectId(ref) };
		} else if (NUMERIC_RE.test(ref)) {
			filter = { legacyId: Number(ref) };
		} else {
			return null;
		}
		const def = yield* fromPromise(() => StoreItemModel.findOne(filter).lean());
		return def ? toItemView(def) : null;
	}
);

export const resolveStoreItem = (ref: string): Promise<ItemView | null> =>
	runPromise(resolveStoreItemEffect(ref));

/** Listings for credits, or listings that ask for items. */
export type ListingKind = "credits" | "items";

export interface ListingsForItemOptions {
	kind?: ListingKind;
	viewerId?: Id | null;
}

/**
 * market.php?id=: active listings of one item, cheapest first (cursor on
 * price). `kind` "credits" (the default, all older clients know) leaves out
 * the listings that ask for items; "items" returns only those, fewest credits
 * on top first.
 */
export const listingsForItemEffect = Effect.fn("market.listingsForItem")(
	function* (
		itemId: Id,
		cursor?: string,
		limit = 50,
		{ kind = "credits", viewerId }: ListingsForItemOptions = {}
	) {
		const after = yield* cursorFilterEffect(cursor, "price", 1);
		const docs = yield* fromPromise(() =>
			MarketListingModel.find({
				$and: [
					{
						forItems: kind === "items" ? true : { $ne: true },
						itemId: toObjectId(itemId),
						status: "active",
						// Only the first page: a cursor's price range has no such rows.
						...(cursor ? {} : HAS_PRICE),
					},
					after,
				],
			})
				.sort([
					["price", 1],
					["_id", 1],
				])
				.limit(limit + 1)
				.lean<ListingLean[]>()
		);
		const page = cursorPage(docs, limit, (d) => ({ id: d._id, v: d.price }));
		const listings: CursorPage<ListingView> = {
			items: yield* toListingViewsEffect(page.items, viewerId),
			nextCursor: page.nextCursor,
		};
		return listings;
	}
);

export const listingsForItem = (
	itemId: Id,
	cursor?: string,
	limit = 50,
	options: ListingsForItemOptions = {}
): Promise<CursorPage<ListingView>> =>
	runPromise(listingsForItemEffect(itemId, cursor, limit, options));

/** load_user_listings.php: the caller's active listings, newest first. */
/** A player's active listings; `viewerId` (default: the player) as in toListingViews. */
export const listingsOfUserEffect = Effect.fn("market.listingsOfUser")(
	function* (
		userId: Id,
		cursor?: string,
		limit = 50,
		viewerId: Id | null = userId
	) {
		const after = yield* datedCursorEffect(cursor, "createdAt");
		const own = String(viewerId) === String(userId);
		const docs = yield* fromPromise(() =>
			MarketListingModel.find({
				$and: [
					{
						sellerId: toObjectId(userId),
						status: "active",
						...(own ? {} : HAS_PRICE),
					},
					after,
				],
			})
				.sort([
					["createdAt", -1],
					["_id", -1],
				])
				.limit(limit + 1)
				.lean<ListingLean[]>()
		);
		const page = cursorPage(docs, limit, (d) => ({
			id: d._id,
			v: d.createdAt ?? NO_DATE,
		}));
		const listings: CursorPage<ListingView> = {
			items: yield* toListingViewsEffect(page.items, viewerId),
			nextCursor: page.nextCursor,
		};
		return listings;
	}
);

export const listingsOfUser = (
	userId: Id,
	cursor?: string,
	limit = 50,
	viewerId: Id | null = userId
): Promise<CursorPage<ListingView>> =>
	runPromise(listingsOfUserEffect(userId, cursor, limit, viewerId));
