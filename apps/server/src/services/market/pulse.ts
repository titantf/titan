// GET /api/market/pulse: what is moving on the Marketplace right now. The
// header facts, the ticker of the newest sales and the shelves above the grid
// (just listed, most traded today, wanted). Viewer-independent and only
// reads: one set of bounded queries per process per TTL.
//
// Nobody's name is in here: a sale is an item, a price and a time, a buy
// order is an item, a price and a quantity (as on the item page).
import type { MarketPulse } from "@hype/contracts/market-browse";
import {
	PULSE_SHELF_LIMIT,
	PULSE_TICKER_LIMIT,
} from "@hype/contracts/market-browse-limits";
import { isShownItemType } from "@hype/contracts/shop-categories";
import {
	MarketBuyOrderModel,
	MarketListingModel,
	MarketSaleModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";

import { cached } from "../stats/cache";
import { browseIndex } from "./browse-index";
import { asCopy, type ItemView, loadItemViews, type ObjectId } from "./common";
import { loadMoveRefusals } from "./item-refusals";
import { listingCopies } from "./listing-copies";
import { DAY_MS, median } from "./price-math";

/** Starts with "market:overview": listing and order writes clear that prefix. */
export const PULSE_CACHE_KEY = "market:overview:pulse";
export const PULSE_TTL_MS = 15_000;
/** Newest sales of the last 24 hours "most traded" is counted over. */
export const DAY_SALES_SCAN = 5000;

interface SaleRow {
	_id: ObjectId;
	approximate?: boolean | null;
	itemId: ObjectId;
	/** Absent on a sale into a buy order: which copy it was is not kept. */
	listingId?: ObjectId | null;
	price: number;
	soldAt: Date;
}

interface ListedRow {
	_id: ObjectId;
	/** Absent on rows of the legacy import (see createdAtOf). */
	createdAt?: Date | null;
	forItems?: boolean | null;
	itemId: ObjectId;
	price: number;
}

/**
 * The listings the "just listed" shelf may show. Five listings of the old
 * site have no price (packages/db models/market.ts): nobody can buy them and
 * the shelf's price is a number, so they stay off it. They still count as
 * for sale, since their seller can take them back.
 */
const ON_THE_SHELF = {
	$or: [{ forItems: true }, { price: { $gte: 1 } }],
	status: "active" as const,
};

interface WantedRow {
	_id: ObjectId;
	top: number;
	wanted: number;
}

export interface TradedCount {
	itemId: string;
	median24h: number;
	volume24h: number;
}

/**
 * Items by their credit sales, most sold first (the higher median first at
 * the same count). Item trades (price 0) are not counted. Pure.
 */
export function mostTraded(
	sales: readonly { itemId: string; price: number }[],
	limit: number
): TradedCount[] {
	const prices = new Map<string, number[]>();
	for (const sale of sales) {
		if (sale.price <= 0) {
			continue;
		}
		const list = prices.get(sale.itemId);
		if (list) {
			list.push(sale.price);
		} else {
			prices.set(sale.itemId, [sale.price]);
		}
	}
	return [...prices]
		.map(([itemId, list]) => ({
			itemId,
			median24h: median(list) ?? 0,
			volume24h: list.length,
		}))
		.sort(
			(a, b) =>
				b.volume24h - a.volume24h ||
				b.median24h - a.median24h ||
				a.itemId.localeCompare(b.itemId)
		)
		.slice(0, limit);
}

function readSales(now: number) {
	const dayAgo = new Date(now - DAY_MS);
	return Promise.all([
		MarketSaleModel.countDocuments({ soldAt: { $gte: dayAgo } }),
		// Item trades carry no price and stay out of the ticker: read a few
		// more rows than it shows instead of filtering in the query.
		MarketSaleModel.find(
			{},
			{ approximate: 1, itemId: 1, listingId: 1, price: 1, soldAt: 1 }
		)
			.sort({ soldAt: -1 })
			.limit(PULSE_TICKER_LIMIT * 3)
			.lean<SaleRow[]>(),
		// "Most traded" takes the sales the item page counts: no wash trades.
		MarketSaleModel.find(
			{ excluded: null, soldAt: { $gte: dayAgo } },
			{ _id: 0, itemId: 1, price: 1 }
		)
			.sort({ soldAt: -1 })
			.limit(DAY_SALES_SCAN)
			.lean<{ itemId: ObjectId; price: number }[]>(),
	]);
}

function readOrders(now: number) {
	const open = {
		expiresAt: { $gt: new Date(now) },
		status: "open" as const,
	};
	return Promise.all([
		MarketBuyOrderModel.countDocuments(open),
		MarketBuyOrderModel.aggregate<WantedRow>([
			{ $match: { ...open, remaining: { $gte: 1 } } },
			{
				$group: {
					_id: "$itemId",
					top: { $max: "$price" },
					wanted: { $sum: "$remaining" },
				},
			},
			{ $sort: { top: -1, _id: 1 } },
			// A few more than the shelf shows: readPulse leaves out what was
			// switched off since.
			{ $limit: PULSE_SHELF_LIMIT * 3 },
		]),
	]);
}

function readListings() {
	return Promise.all([
		MarketListingModel.countDocuments({ status: "active" }),
		MarketListingModel.find(ON_THE_SHELF, {
			createdAt: 1,
			forItems: 1,
			itemId: 1,
			price: 1,
		})
			.sort({ createdAt: -1, _id: -1 })
			// A few more than the shelf shows, as for the wanted items.
			.limit(PULSE_SHELF_LIMIT * 3)
			.lean<ListedRow[]>(),
	]);
}

async function readPulse(): Promise<MarketPulse> {
	const now = Date.now();
	const [
		index,
		[forSale, listed],
		[sold24h, newest, daySales],
		[openOrders, wantedRows],
	] = await Promise.all([
		browseIndex(),
		readListings(),
		readSales(now),
		readOrders(now),
	]);
	const tickerRows = newest
		.filter((s) => s.price > 0)
		.slice(0, PULSE_TICKER_LIMIT);
	const traded = mostTraded(
		daySales.map((s) => ({ itemId: String(s.itemId), price: s.price })),
		PULSE_SHELF_LIMIT
	);
	const lowest = new Map(index.map((e) => [e.item.id, e.minPrice]));
	const known = new Map<string, ItemView>(
		index.map((e) => [e.item.id, e.item])
	);
	// Sold and wanted items need not be listed right now: load those too.
	const missing = [
		...tickerRows.map((s) => String(s.itemId)),
		...traded.map((t) => t.itemId),
		...wantedRows.map((w) => String(w._id)),
		...listed.map((l) => String(l.itemId)),
	].filter((id) => !known.has(id));
	const [views, copies, refusals] = await Promise.all([
		loadItemViews(missing),
		// Shown to everybody, so as nobody in particular sees them.
		listingCopies(
			[...tickerRows.map((s) => s.listingId), ...listed.map((l) => l._id)],
			null
		),
		loadMoveRefusals([
			...listed.map((l) => l.itemId),
			...wantedRows.map((w) => w._id),
		]),
	]);
	// Not what was switched off since: nobody can buy or sell it.
	const onMarket = (itemId: ObjectId) => !refusals.get(String(itemId))?.market;
	for (const [id, item] of views) {
		known.set(id, item);
	}
	const withItem = <T, R>(
		rows: readonly T[],
		idOf: (row: T) => string,
		view: (row: T, item: ItemView) => R
	): R[] =>
		rows.flatMap((row) => {
			const item = known.get(idOf(row));
			// Pets stay off the shelves until their release (#1608).
			return item && isShownItemType(item.type) ? [view(row, item)] : [];
		});
	return {
		facts: { forSale, items: index.length, openOrders, sold24h },
		justListed: withItem(
			listed.filter((l) => onMarket(l.itemId)),
			(l) => String(l.itemId),
			(l, item) => ({
				createdAt: createdIsoOf(l),
				forItems: l.forItems === true,
				id: String(l._id),
				item: asCopy(item, copies.get(String(l._id))) ?? item,
				price: l.forItems === true ? null : l.price,
			})
		).slice(0, PULSE_SHELF_LIMIT),
		mostTraded: withItem(
			traded,
			(t) => t.itemId,
			(t, item) => ({
				item,
				median24h: t.median24h,
				minPrice: lowest.get(t.itemId) ?? null,
				volume24h: t.volume24h,
			})
		),
		ticker: withItem(
			tickerRows,
			(s) => String(s.itemId),
			(s, item) => ({
				approximate: s.approximate === true,
				id: String(s._id),
				item: asCopy(item, copies.get(String(s.listingId))) ?? item,
				price: s.price,
				soldAt: s.soldAt.toISOString(),
			})
		),
		wanted: withItem(
			wantedRows.filter((w) => onMarket(w._id)).slice(0, PULSE_SHELF_LIMIT),
			(w) => String(w._id),
			(w, item) => ({
				item,
				minPrice: lowest.get(String(w._id)) ?? null,
				topOrder: w.top,
				wanted: w.wanted,
			})
		),
	};
}

/** Header facts, ticker and shelves, cached for PULSE_TTL_MS. */
export function marketPulse(): Promise<MarketPulse> {
	return cached(PULSE_CACHE_KEY, PULSE_TTL_MS, readPulse);
}
