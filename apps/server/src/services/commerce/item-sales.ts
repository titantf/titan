// How many copies of an item the shop sold (#1631), counted in advance by the
// commerce-item-sales job, so no page counts orders. A sold copy is one a
// player paid for (credits or gems, also as a present for somebody else);
// staff grants, rewards and drops are no shop purchases and never count. The
// shop has no refunds, but a supply order that was cancelled or refunded before
// it arrived sold nothing. Sales between players are counted apart.
import {
	ITEM_SALES_DAYS,
	type ItemNumbers,
	type ItemSales,
	TILE_SOLD_MIN,
} from "@hype/contracts/item-sales";
import {
	ItemSalesModel,
	MarketSaleModel,
	mongoose,
	ShopPurchaseModel,
	SupplyOrderModel,
} from "@hype/db";

import { ownedKept } from "../inventory/staff-items/facts";
import { BRIEF_STALE_MS, cached } from "../stats/cache";
import { dayKey } from "./daily-sales-pick";
import { sortBy } from "./sort";
import type { ObjectId } from "./types";

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** How long one item's numbers are shared. */
const NUMBERS_TTL_MS = 60_000;
/** The first order does not change; read it again now and then. */
const SINCE_TTL_MS = 10 * 60_000;
/** The cache keys of the numbers (tests clear them). */
export const ITEM_NUMBERS_CACHE_PREFIX = "items:numbers:";

interface DayCount {
	day: string;
	n: number;
}

interface CountedItem {
	_id: ObjectId;
	/** `day` is null for the sales before the chart's first day. */
	days: { day: string | null; n: number }[];
	total: number;
	week: number;
}

/** The first UTC day of the chart that ends on the day of `now`. */
const chartStart = (now: Date): string =>
	dayKey(new Date(now.getTime() - (ITEM_SALES_DAYS - 1) * DAY_MS));

/**
 * Counts every item's paid shop sales again. A full recount cannot drift; with
 * millions of orders it should count only the new ones instead.
 */
export async function countItemSales(
	now = new Date()
): Promise<{ items: number }> {
	const weekStart = new Date(now.getTime() - WEEK_MS);
	const firstDay = new Date(`${chartStart(now)}T00:00:00.000Z`);
	// The purchases of the supply orders whose price went back.
	const undone = await SupplyOrderModel.distinct("purchaseId", {
		status: { $in: ["cancelled", "refunded"] },
	});
	const rows = await ShopPurchaseModel.aggregate<CountedItem>([
		...(undone.length > 0 ? [{ $match: { _id: { $nin: undone } } }] : []),
		{ $project: { createdAt: 1, "items.itemId": 1, "items.price": 1 } },
		{ $unwind: "$items" },
		{
			$match: {
				"items.itemId": { $type: "objectId" },
				"items.price": { $gt: 0 },
			},
		},
		{
			$group: {
				_id: {
					day: {
						$cond: [
							{ $gte: ["$createdAt", firstDay] },
							{ $dateToString: { date: "$createdAt", format: "%Y-%m-%d" } },
							null,
						],
					},
					itemId: "$items.itemId",
				},
				n: { $sum: 1 },
				week: {
					$sum: { $cond: [{ $gte: ["$createdAt", weekStart] }, 1, 0] },
				},
			},
		},
		{ $sort: { "_id.day": 1 } },
		{
			$group: {
				_id: "$_id.itemId",
				days: { $push: { day: "$_id.day", n: "$n" } },
				total: { $sum: "$n" },
				week: { $sum: "$week" },
			},
		},
	]);
	if (rows.length > 0) {
		await ItemSalesModel.bulkWrite(
			rows.map((row) => ({
				updateOne: {
					filter: { _id: row._id },
					update: {
						$set: {
							countedAt: now,
							days: row.days.filter((d): d is DayCount => d.day !== null),
							total: row.total,
							week: row.week,
						},
					},
					upsert: true,
				},
			})),
			{ ordered: false }
		);
	}
	await ItemSalesModel.deleteMany({ countedAt: { $lt: now } });
	return { items: rows.length };
}

/**
 * One row per day for the chart, empty days included: the last days, or from
 * the first counted order when that is more recent.
 */
export function chartDays(
	sold: readonly DayCount[],
	since: Date,
	now: Date
): { day: string; sold: number }[] {
	const counts = new Map(sold.map((row) => [row.day, row.n]));
	const start = chartStart(now);
	const first = dayKey(since) > start ? dayKey(since) : start;
	const last = dayKey(now);
	const days: { day: string; sold: number }[] = [];
	for (
		let at = Date.parse(`${first}T00:00:00.000Z`);
		dayKey(new Date(at)) <= last;
		at += DAY_MS
	) {
		const day = dayKey(new Date(at));
		days.push({ day, sold: counts.get(day) ?? 0 });
	}
	return days;
}

/** When the shop's counted orders start (they begin with this site). */
const firstOrderAt = (): Promise<Date | null> =>
	cached(`${ITEM_NUMBERS_CACHE_PREFIX}since`, SINCE_TTL_MS, async () => {
		const row = await ShopPurchaseModel.findOne({}, { createdAt: 1 })
			.sort({ _id: 1 })
			.lean<{ createdAt: Date }>();
		return row?.createdAt ?? null;
	});

async function shopSales(
	itemId: ObjectId,
	now: Date
): Promise<ItemSales["shop"]> {
	const [row, since] = await Promise.all([
		ItemSalesModel.findById(itemId).lean<{
			days: DayCount[];
			total: number;
			week: number;
		}>(),
		firstOrderAt(),
	]);
	if (!(row && since)) {
		return null;
	}
	return {
		days: chartDays(row.days, since, now),
		since: since.toISOString(),
		total: row.total,
		week: row.week,
	};
}

async function marketSales(itemId: ObjectId): Promise<ItemSales["market"]> {
	// Counted sales only: no wash trades and no swaps for items.
	const filter = { excluded: null, itemId, price: { $gt: 0 } };
	const [last, sold] = await Promise.all([
		MarketSaleModel.findOne(filter, { price: 1, soldAt: 1 })
			.sort(sortBy(["soldAt", -1], ["_id", -1]))
			.lean<{ price: number; soldAt: Date }>(),
		MarketSaleModel.countDocuments(filter),
	]);
	return last
		? { lastPrice: last.price, lastSoldAt: last.soldAt.toISOString(), sold }
		: null;
}

/**
 * One item's sales in the shop and between players. Past their minute they
 * still answer for a few more while they are read again (#5284).
 */
export const itemSales = (id: string): Promise<ItemSales> =>
	cached(
		`${ITEM_NUMBERS_CACHE_PREFIX}sales:${id}`,
		NUMBERS_TTL_MS,
		async () => {
			const itemId = new mongoose.Types.ObjectId(id);
			const [market, shop] = await Promise.all([
				marketSales(itemId),
				shopSales(itemId, new Date()),
			]);
			return { market, shop };
		},
		BRIEF_STALE_MS
	);

/**
 * How many copies of an item exist and how many players own one, about an hour
 * old at most. Totals of everybody, private players too: they name nobody.
 */
export async function itemCirculation(
	id: string
): Promise<ItemNumbers["circulation"]> {
	const owned = await ownedKept(new mongoose.Types.ObjectId(id));
	return { copies: owned.copies, owners: owned.players };
}

/** One item's sales, how many copies exist and how many players own one. */
export async function itemNumbers(id: string): Promise<ItemNumbers> {
	const [circulation, sales] = await Promise.all([
		itemCirculation(id),
		itemSales(id),
	]);
	return { circulation, sales };
}

/** The shop items with `soldThisWeek` on the ones that sell well. */
export async function withSoldThisWeek<T extends { id: string }>(
	items: readonly T[]
): Promise<(T & { soldThisWeek?: number })[]> {
	const rows = await ItemSalesModel.find(
		{
			_id: { $in: items.map(({ id }) => new mongoose.Types.ObjectId(id)) },
			week: { $gte: TILE_SOLD_MIN },
		},
		{ week: 1 }
	).lean<{ _id: ObjectId; week: number }[]>();
	const week = new Map(rows.map((row) => [String(row._id), row.week]));
	return items.map((item) => {
		const soldThisWeek = week.get(item.id);
		return soldThisWeek === undefined ? item : { ...item, soldThisWeek };
	});
}

/** Every item's counts, for the catalog's "Best selling" orders. */
export async function allItemSales(): Promise<
	Map<string, { total: number; week: number }>
> {
	const rows = await ItemSalesModel.find({}, { total: 1, week: 1 }).lean<
		{ _id: ObjectId; total: number; week: number }[]
	>();
	return new Map(
		rows.map(({ _id, total, week }) => [String(_id), { total, week }])
	);
}
