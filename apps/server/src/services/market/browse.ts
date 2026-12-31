// GET /api/market/browse: the Marketplace grid. Every filter, sort and page
// is applied here, on the cached list of items with listings (./browse-index.ts),
// so the browser never filters a whole page itself. Only reads.
//
// Rules:
// - A price filter and "I can afford" look at the LOWEST credit price of an
//   item, the price its card shows. An item whose every listing asks for
//   items has no credit price and matches neither.
// - "I can trade for it" keeps an item when one of its listings that ask for
//   items could be closed by the caller right now (the market package's own
//   rule, `viewerCanFulfil`), looking at the newest TRADE_SCAN such listings.
// - The numbers of a card (top buy order, 24 hour median and volume, the
//   small price line) are read for the page's items only.
import {
	compareTypeFilters,
	itemFilterKeys,
	typeFilterTest,
} from "@hype/contracts/item-type-filter";
import { ITEM_QUALITIES } from "@hype/contracts/items";
import type {
	BrowseFacet,
	BrowseGroup,
	BrowsePage,
	BrowseQuery,
	BrowseSort,
} from "@hype/contracts/market-browse";
import { BROWSE_SPARK_DAYS } from "@hype/contracts/market-browse-limits";
import { MarketListingModel, MarketSaleModel } from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";

import { type BrowseEntry, browseIndex } from "./browse-index";
import { topOrderByItem } from "./buy-order-views";
import { type Id, matchesSearch, type ObjectId, toObjectId } from "./common";
import { type ListingLean, toListingViews } from "./listing-views";
import {
	bucketize,
	DAY_MS,
	median,
	type SalePoint,
	startOfUtcDay,
} from "./price-math";

/** Newest listings that ask for items checked for "I can trade for it". */
export const TRADE_SCAN = 300;
/** Newest sales of a page's items read for the card numbers. */
export const SALES_SCAN = 3000;

/** What the caller brings to the viewer-dependent filters. */
export interface BrowseViewer {
	/** Spendable credits, in cents. */
	credits: number;
	/** Items with a listing the caller could trade for; null: not asked. */
	tradable: ReadonlySet<string> | null;
}

export type BrowseFilters = Pick<
	BrowseQuery,
	| "afford"
	| "gender"
	| "items"
	| "maxPrice"
	| "minPrice"
	| "mode"
	| "q"
	| "quality"
	| "shiny"
	| "tradable"
	| "type"
>;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function matchesPrice(entry: BrowseEntry, filters: BrowseFilters): boolean {
	const { maxPrice, minPrice } = filters;
	if (minPrice === undefined && maxPrice === undefined) {
		return true;
	}
	if (entry.minPrice === null) {
		return false;
	}
	return (
		(minPrice === undefined || entry.minPrice >= minPrice) &&
		(maxPrice === undefined || entry.minPrice <= maxPrice)
	);
}

function matchesMode(entry: BrowseEntry, mode: BrowseFilters["mode"]): boolean {
	if (mode === "credits") {
		return entry.count > entry.forItemsCount;
	}
	if (mode === "items") {
		return entry.forItemsCount > 0;
	}
	return true;
}

const canAfford = (entry: BrowseEntry, viewer: BrowseViewer | null) =>
	viewer !== null &&
	entry.minPrice !== null &&
	entry.minPrice <= viewer.credits;

/** The entries that pass every filter. Pure. */
export function filterEntries(
	entries: readonly BrowseEntry[],
	filters: BrowseFilters,
	viewer: BrowseViewer | null
): BrowseEntry[] {
	const only = filters.items
		? new Set(filters.items.toLowerCase().split(","))
		: null;
	const fitsType = typeFilterTest(filters.type);
	return entries.filter(
		(entry) =>
			(!only || only.has(entry.item.id)) &&
			fitsType(entry.item) &&
			(!filters.quality || same(entry.item.quality, filters.quality)) &&
			matchesSearch(entry.item, filters.q) &&
			matchesMode(entry, filters.mode) &&
			matchesPrice(entry, filters) &&
			(!filters.gender || Boolean(entry.genders?.includes(filters.gender))) &&
			(!filters.shiny || Boolean(entry.shinyCount)) &&
			(!filters.afford || canAfford(entry, viewer)) &&
			(!filters.tradable || Boolean(viewer?.tradable?.has(entry.item.id)))
	);
}

const byName = (a: BrowseEntry, b: BrowseEntry) =>
	a.item.name.localeCompare(b.item.name, "en", { sensitivity: "base" }) ||
	a.item.quality.localeCompare(b.item.quality, "en");
/** Last tie-breaker of every sort: pages never repeat or skip an item. */
const byId = (a: BrowseEntry, b: BrowseEntry) =>
	a.item.id < b.item.id ? -1 : Number(a.item.id > b.item.id);

/** Items without a credit price go last, whichever way the prices run. */
function byPrice(dir: 1 | -1) {
	return (a: BrowseEntry, b: BrowseEntry) => {
		if (a.minPrice === null || b.minPrice === null) {
			return Number(a.minPrice === null) - Number(b.minPrice === null);
		}
		return (a.minPrice - b.minPrice) * dir;
	};
}

const SORTERS: Record<BrowseSort, (a: BrowseEntry, b: BrowseEntry) => number> =
	{
		count: (a, b) => b.count - a.count || byName(a, b),
		name: byName,
		price_asc: byPrice(1),
		price_desc: byPrice(-1),
		recent: (a, b) => b.listedAt - a.listedAt,
	};

/** A sorted copy. Pure. */
export function sortEntries(
	entries: readonly BrowseEntry[],
	sort: BrowseSort
): BrowseEntry[] {
	const sorter = SORTERS[sort];
	return [...entries].sort((a, b) => sorter(a, b) || byId(a, b));
}

function tally(values: readonly string[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const value of values) {
		if (value) {
			counts.set(value, (counts.get(value) ?? 0) + 1);
		}
	}
	return counts;
}

const toFacets = (counts: Map<string, number>): BrowseFacet[] =>
	[...counts].map(([value, count]) => ({ count, value }));

/**
 * The types and qualities that exist on the market right now (before any
 * filter): types by name, the kinds of site look after theirs, qualities from
 * Common up. Pure.
 */
export function facetsOf(
	entries: readonly BrowseEntry[]
): BrowsePage["facets"] {
	const rank = (quality: string) => {
		const at = (ITEM_QUALITIES as readonly string[]).indexOf(quality);
		return at === -1 ? ITEM_QUALITIES.length : at;
	};
	const genders = toFacets(tally(entries.flatMap((e) => e.genders ?? [])));
	return {
		...(genders.length > 0
			? { genders: genders.sort((a, b) => a.value.localeCompare(b.value)) }
			: {}),
		qualities: toFacets(tally(entries.map((e) => e.item.quality))).sort(
			(a, b) =>
				rank(a.value) - rank(b.value) || a.value.localeCompare(b.value, "en")
		),
		types: toFacets(tally(entries.flatMap((e) => itemFilterKeys(e.item)))).sort(
			(a, b) => compareTypeFilters(a.value, b.value)
		),
	};
}

export interface SaleStats {
	median24h: number | null;
	spark: number[];
	volume24h: number;
}

/**
 * Card numbers from the credit sales of one item, newest window first: the
 * last 24 hours (`now - 24 h < at <= now`, as on the item page) and the
 * median of each UTC day with a sale, oldest first. Pure.
 */
export function saleStatsOf(
	points: readonly SalePoint[],
	now: number
): SaleStats {
	const day = points
		.filter((p) => p.at > now - DAY_MS && p.at <= now)
		.map((p) => p.price);
	return {
		median24h: median(day),
		spark: bucketize(points, DAY_MS).map((b) => b.median),
		volume24h: day.length,
	};
}

/**
 * Counted credit sales of the page's items (no wash trades, as on the item
 * page) over the days the small price line covers.
 */
async function saleStatsByItem(
	itemIds: ObjectId[],
	now: number
): Promise<Map<string, SaleStats>> {
	if (itemIds.length === 0) {
		return new Map();
	}
	const since = startOfUtcDay(now) - (BROWSE_SPARK_DAYS - 1) * DAY_MS;
	const rows = await MarketSaleModel.find(
		{
			excluded: null,
			itemId: { $in: itemIds },
			price: { $gt: 0 },
			soldAt: { $gte: new Date(since) },
		},
		{ _id: 0, itemId: 1, price: 1, soldAt: 1 }
	)
		.sort({ soldAt: -1, _id: -1 })
		.limit(SALES_SCAN)
		.lean<{ itemId: ObjectId; price: number; soldAt: Date }[]>();
	const byItem = new Map<string, SalePoint[]>();
	for (const row of rows) {
		const key = String(row.itemId);
		const point = { at: row.soldAt.getTime(), price: row.price };
		const points = byItem.get(key);
		if (points) {
			points.push(point);
		} else {
			byItem.set(key, [point]);
		}
	}
	return new Map(
		[...byItem].map(([key, points]) => [key, saleStatsOf(points, now)])
	);
}

/** Items with a listing asking for items that `userId` could close right now. */
export async function tradableItemIds(userId: Id): Promise<Set<string>> {
	const docs = await MarketListingModel.find({
		forItems: true,
		sellerId: { $ne: toObjectId(userId) },
		status: "active",
	})
		.sort({ createdAt: -1, _id: -1 })
		.limit(TRADE_SCAN)
		.lean<ListingLean[]>();
	const views = await toListingViews(docs, userId);
	const ids = new Set<string>();
	for (const [i, view] of views.entries()) {
		const doc = docs[i];
		if (doc && view.viewerCanFulfil) {
			ids.add(String(doc.itemId));
		}
	}
	return ids;
}

async function toGroups(
	entries: readonly BrowseEntry[],
	now: number
): Promise<BrowseGroup[]> {
	const ids = entries.map((e) => toObjectId(e.item.id));
	const [topOrders, sales] = await Promise.all([
		topOrderByItem(ids),
		saleStatsByItem(ids, now),
	]);
	return entries.map((entry) => {
		const stats = sales.get(entry.item.id);
		return {
			count: entry.count,
			forItemsCount: entry.forItemsCount,
			item: entry.item,
			listedAt: new Date(entry.listedAt).toISOString(),
			median24h: stats?.median24h ?? null,
			minPrice: entry.minPrice,
			...(entry.shinyCount ? { shinyCount: entry.shinyCount } : {}),
			spark: stats?.spark ?? [],
			topOrder: topOrders.get(entry.item.id) ?? null,
			volume24h: stats?.volume24h ?? 0,
		};
	});
}

/**
 * One page of the grid. `viewer` is the signed-in caller (the route answers
 * 401 before this when "afford" or "tradable" is asked signed out).
 */
export async function browseMarket(
	query: BrowseQuery,
	viewer: { credits: number; userId: Id } | null
): Promise<BrowsePage> {
	const [index, tradable] = await Promise.all([
		browseIndex(),
		query.tradable && viewer ? tradableItemIds(viewer.userId) : null,
	]);
	const matched = sortEntries(
		filterEntries(
			index,
			query,
			viewer ? { credits: viewer.credits, tradable } : null
		),
		query.sort
	);
	const skip = (query.page - 1) * query.limit;
	const items = await toGroups(
		matched.slice(skip, skip + query.limit),
		Date.now()
	);
	return {
		facets: facetsOf(index),
		...pageResult(items, matched.length, query),
	};
}
