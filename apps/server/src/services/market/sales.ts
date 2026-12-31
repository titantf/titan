// Sales history of the Marketplace: the numbers, the price chart and the
// recent sales of one item, plus a player's own sales and purchases.
//
// Reads are bounded: one item's sales come from {itemId, soldAt, _id}, at
// most SCAN_LIMIT newest rows of the window; the long chart ranges read one
// MarketDailyBucket per day (see sales-rollup.ts). Item trades (price 0) are
// left out of every price figure.
import {
	type MarketSummary,
	type MySale,
	type MySaleSide,
	PRICE_HISTORY_MAX_DAYS,
	type PriceHistory,
	type PriceHistoryRange,
	RECENT_SALES_LIMIT,
	type SaleRecord,
} from "@hype/contracts/market-exchange";
import type { CursorPage } from "@hype/contracts/pagination";
import {
	MarketDailyBucketModel,
	MarketListingModel,
	MarketSaleModel,
} from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import { cached } from "../stats/cache";
import { HAS_PRICE } from "./browse-index";
import { orderBook } from "./buy-order-views";
import {
	asCopy,
	type Id,
	loadItemViews,
	type ObjectId,
	toObjectId,
} from "./common";
import { loadMoveRefusals } from "./item-refusals";
import { listingCopies } from "./listing-copies";
import {
	bucketize,
	DAY_MS,
	HOUR_MS,
	type SaleBucket,
	type SalePoint,
	startOfUtcDay,
	summarizeSales,
} from "./price-math";
import { itemCache } from "./settlement";

/** Newest sales of one item a single read looks at. */
export const SCAN_LIMIT = 5000;
const ITEM_TTL_MS = 15_000;
const LONG_RANGE_TTL_MS = 60_000;

interface SaleLean {
	_id: ObjectId;
	approximate?: boolean | null;
	buyerId: ObjectId;
	excluded?: string | null;
	extraCredits?: number | null;
	fee?: number | null;
	itemId: ObjectId;
	/** Absent on a sale into a buy order: which copy it was is not kept. */
	listingId?: ObjectId | null;
	price: number;
	sellerId: ObjectId;
	soldAt: Date;
	source: string;
}

/** Credit sales of one item since `since`, newest first (at most SCAN_LIMIT). */
async function salePoints(itemId: Id, since: number): Promise<SalePoint[]> {
	const rows = await MarketSaleModel.find(
		{
			// Counted sales only: no wash trades, no item trades.
			excluded: null,
			itemId: toObjectId(itemId),
			price: { $gt: 0 },
			soldAt: { $gte: new Date(since) },
		},
		{ _id: 0, price: 1, soldAt: 1 }
	)
		.sort({ soldAt: -1, _id: -1 })
		.limit(SCAN_LIMIT)
		.lean<{ price: number; soldAt: Date }[]>();
	return rows.map((r) => ({ at: r.soldAt.getTime(), price: r.price }));
}

async function readSummary(itemId: string): Promise<MarketSummary> {
	const now = Date.now();
	const [points, lowest, book, refusals] = await Promise.all([
		salePoints(itemId, now - 14 * DAY_MS),
		MarketListingModel.findOne(
			// No price sorts before every number, so it would be the lowest (#5719).
			{
				...HAS_PRICE,
				forItems: { $ne: true },
				itemId: toObjectId(itemId),
				status: "active",
			},
			{ price: 1 }
		)
			.sort({ price: 1, _id: 1 })
			.lean<{ price: number }>(),
		orderBook(itemId),
		loadMoveRefusals([itemId]),
	]);
	// Switched off since: nobody can buy what is still listed.
	const forSale = !refusals.get(itemId)?.market;
	return {
		...summarizeSales(points, now),
		lowestListing: forSale ? (lowest?.price ?? null) : null,
		orderCount: book.orders,
		ordersWanted: book.wanted,
		topOrder: book.levels[0]?.price ?? null,
	};
}

/** Lowest listing, medians, volume, weekly change and the top buy order. */
export function itemSummary(itemId: string): Promise<MarketSummary> {
	return cached(itemCache(itemId, "summary"), ITEM_TTL_MS, () =>
		readSummary(itemId)
	);
}

const toPoint = (b: SaleBucket) => ({
	high: b.high,
	low: b.low,
	median: b.median,
	t: new Date(b.t).toISOString(),
	volume: b.count,
});

async function readHistory(
	itemId: string,
	range: PriceHistoryRange
): Promise<PriceHistory> {
	const now = Date.now();
	if (range === "7d") {
		const points = await salePoints(itemId, now - 7 * DAY_MS);
		return {
			bucket: "hour",
			points: bucketize(points, HOUR_MS).map(toPoint),
			range,
		};
	}
	const today = startOfUtcDay(now);
	// Yesterday and today are read live: the roll-up job has a full day to
	// write a finished day before the chart depends on its bucket.
	const liveFrom = today - DAY_MS;
	const days = range === "30d" ? 30 : PRICE_HISTORY_MAX_DAYS;
	const from = today - (days - 1) * DAY_MS;
	const [rolled, live] = await Promise.all([
		MarketDailyBucketModel.find(
			{
				day: { $gte: new Date(from), $lt: new Date(liveFrom) },
				itemId: toObjectId(itemId),
			},
			{ _id: 0, count: 1, day: 1, high: 1, low: 1, median: 1 }
		)
			.sort({ day: -1 })
			.limit(PRICE_HISTORY_MAX_DAYS)
			.lean<
				{
					count: number;
					day: Date;
					high: number;
					low: number;
					median: number;
				}[]
			>(),
		salePoints(itemId, liveFrom),
	]);
	const older = rolled
		.map((b) => ({
			count: b.count,
			high: b.high,
			low: b.low,
			median: b.median,
			t: b.day.getTime(),
		}))
		.reverse();
	return {
		bucket: "day",
		points: [...older, ...bucketize(live, DAY_MS)].map(toPoint),
		range,
	};
}

/** Price chart: hourly buckets for 7 days, UTC days for 30 days and all time. */
export function itemHistory(
	itemId: string,
	range: PriceHistoryRange
): Promise<PriceHistory> {
	return cached(
		itemCache(itemId, `history:${range}`),
		range === "7d" ? ITEM_TTL_MS : LONG_RANGE_TTL_MS,
		() => readHistory(itemId, range)
	);
}

const toSaleRecord = (s: SaleLean): SaleRecord => ({
	approximate: Boolean(s.approximate),
	counted: s.price > 0 && !s.excluded,
	forItems: s.source === "item_trade",
	id: String(s._id),
	price: s.price,
	soldAt: s.soldAt.toISOString(),
	viaBuyOrder: s.source === "buy_order",
});

/** The newest sales of one item: price and time, nobody's name. */
export function recentSales(itemId: string): Promise<SaleRecord[]> {
	return cached(itemCache(itemId, "sales"), ITEM_TTL_MS, async () => {
		const rows = await MarketSaleModel.find({ itemId: toObjectId(itemId) })
			.sort({ soldAt: -1, _id: -1 })
			.limit(RECENT_SALES_LIMIT)
			.lean<SaleLean[]>();
		return rows.map(toSaleRecord);
	});
}

/** The caller's own purchases or sales, newest first. */
export async function mySales(
	userId: Id,
	side: MySaleSide,
	cursor?: string,
	limit = 50
): Promise<CursorPage<MySale>> {
	const field = side === "bought" ? "buyerId" : "sellerId";
	const docs = await MarketSaleModel.find({
		$and: [{ [field]: toObjectId(userId) }, cursorFilter(cursor, "soldAt", -1)],
	})
		.sort([
			["soldAt", -1],
			["_id", -1],
		])
		.limit(limit + 1)
		.lean<SaleLean[]>();
	const page = cursorPage(docs, limit, (d) => ({ id: d._id, v: d.soldAt }));
	const [items, copies] = await Promise.all([
		loadItemViews(page.items.map((d) => d.itemId)),
		listingCopies(
			page.items.map((d) => d.listingId),
			userId
		),
	]);
	return {
		items: page.items.map((d) => ({
			extraCredits: d.extraCredits ?? 0,
			fee: d.fee ?? 0,
			forItems: d.source === "item_trade",
			id: String(d._id),
			item: asCopy(
				items.get(String(d.itemId)),
				copies.get(String(d.listingId))
			),
			price: d.price,
			side,
			soldAt: d.soldAt.toISOString(),
			viaAuction: d.source === "auction",
			viaBuyOrder: d.source === "buy_order",
		})),
		nextCursor: page.nextCursor,
	};
}

/** Credit sales in the last 24 hours per item (the market list). */
export async function volume24hByItem(
	itemIds: ObjectId[]
): Promise<Map<string, number>> {
	if (itemIds.length === 0) {
		return new Map();
	}
	const rows = await MarketSaleModel.aggregate<{ _id: ObjectId; n: number }>([
		{
			$match: {
				excluded: null,
				itemId: { $in: itemIds },
				price: { $gt: 0 },
				soldAt: { $gte: new Date(Date.now() - DAY_MS) },
			},
		},
		{ $group: { _id: "$itemId", n: { $sum: 1 } } },
	]);
	return new Map(rows.map((r) => [String(r._id), r.n]));
}
