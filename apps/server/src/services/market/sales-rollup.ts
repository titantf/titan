// Two maintenance writes of the sales history, both safe to run again:
// the daily roll-up (job `market-daily-buckets`) and the one-off backfill of
// sale rows for listings that sold before sales were recorded.
import {
	MarketDailyBucketModel,
	MarketListingModel,
	MarketSaleModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { clearCache } from "../stats/cache";
import type { ObjectId } from "./common";
import { DAY_MS, median, startOfUtcDay } from "./price-math";

/** Write the buckets of one finished UTC day (upserts: a re-run rewrites them). */
async function rollDay(day: number): Promise<number> {
	const rows = await MarketSaleModel.aggregate<{
		_id: ObjectId;
		prices: number[];
	}>([
		{
			$match: {
				excluded: null,
				price: { $gt: 0 },
				soldAt: { $gte: new Date(day), $lt: new Date(day + DAY_MS) },
			},
		},
		{ $group: { _id: "$itemId", prices: { $push: "$price" } } },
	]).allowDiskUse(true);
	if (rows.length === 0) {
		return 0;
	}
	const write = () =>
		MarketDailyBucketModel.bulkWrite(
			rows.map((row) => ({
				updateOne: {
					filter: { day: new Date(day), itemId: row._id },
					update: {
						$set: {
							count: row.prices.length,
							high: Math.max(...row.prices),
							low: Math.min(...row.prices),
							median: median(row.prices) ?? 0,
						},
					},
					upsert: true,
				},
			})),
			{ ordered: false }
		);
	try {
		await write();
	} catch (error) {
		// Two runs upserting the same new bucket: the unique {itemId, day}
		// index refuses one insert. The bucket exists now, so write again.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		await write();
	}
	return rows.length;
}

/**
 * Roll finished UTC days into MarketDailyBucket. Continues at the newest
 * rolled day (rewriting it), or at `since`, or at the first sale; then jumps
 * from one day with sales to the next, so quiet stretches cost one query.
 * Today is never rolled: its sales are read live by the chart.
 */
export async function rollupDailyBuckets(
	now = new Date(),
	{ maxDays = 400, since }: { maxDays?: number; since?: Date } = {}
): Promise<{ buckets: number; days: number }> {
	const today = startOfUtcDay(now.getTime());
	let day: number | null = since ? startOfUtcDay(since.getTime()) : null;
	if (day === null) {
		const latest = await MarketDailyBucketModel.findOne({}, { day: 1 })
			.sort({ day: -1 })
			.lean<{ day: Date }>();
		day = latest ? latest.day.getTime() : null;
	}
	if (day === null) {
		const first = await MarketSaleModel.findOne({}, { soldAt: 1 })
			.sort({ soldAt: 1 })
			.lean<{ soldAt: Date }>();
		day = first ? startOfUtcDay(first.soldAt.getTime()) : null;
	}
	let buckets = 0;
	let days = 0;
	while (day !== null && day < today && days < maxDays) {
		// biome-ignore lint/performance/noAwaitInLoops: one day at a time, in order
		buckets += await rollDay(day);
		days += 1;
		const next = await MarketSaleModel.findOne(
			{ soldAt: { $gte: new Date(day + DAY_MS) } },
			{ soldAt: 1 }
		)
			.sort({ soldAt: 1 })
			.lean<{ soldAt: Date }>();
		day = next ? startOfUtcDay(next.soldAt.getTime()) : null;
	}
	if (buckets > 0) {
		clearCache("market:item:");
	}
	return { buckets, days };
}

interface SoldListing {
	_id: ObjectId;
	buyerId?: ObjectId | null;
	closedAt?: Date | null;
	forItems?: boolean | null;
	itemId: ObjectId;
	price: number;
	sellerId: ObjectId;
	updatedAt?: Date | null;
}

async function insertMissing(batch: SoldListing[]): Promise<number> {
	const known = new Set(
		(
			await MarketSaleModel.find(
				{ listingId: { $in: batch.map((l) => l._id) } },
				{ listingId: 1 }
			).lean<{ listingId: ObjectId }[]>()
		).map((s) => String(s.listingId))
	);
	const rows = batch
		.filter((l) => !known.has(String(l._id)))
		.map((l) => ({
			// Rebuilt after the fact, so flagged: the moment is the listing's
			// closing time (or its last write), not a sale recorded as it happened.
			approximate: true,
			buyerId: l.buyerId,
			fee: 0,
			itemId: l.itemId,
			listingId: l._id,
			price: l.forItems ? 0 : l.price,
			sellerId: l.sellerId,
			soldAt: l.closedAt ?? l.updatedAt ?? new Date(),
			source: l.forItems ? "item_trade" : "listing",
		}));
	if (rows.length === 0) {
		return 0;
	}
	try {
		const inserted = await MarketSaleModel.insertMany(rows, { ordered: false });
		return inserted.length;
	} catch (error) {
		// Another run inserted some of them first: the unique {listingId}
		// index refused the copies, the rest went in.
		const bulk = error as {
			insertedDocs?: unknown[];
			writeErrors?: { code?: number }[];
		};
		const duplicatesOnly =
			isDuplicateKeyError(error) ||
			(bulk.writeErrors?.every((e) => e.code === 11_000) ?? false);
		if (!duplicatesOnly) {
			throw error;
		}
		return bulk.insertedDocs?.length ?? 0;
	}
}

/**
 * One-off: a MarketSale for every listing that sold before sales were
 * recorded (they keep price, buyer and `closedAt`). Idempotent: a listing
 * that already has its sale is skipped, and the unique {listingId} index
 * stops a concurrent run from writing it twice. Moves no credits or items.
 */
export async function backfillSales({
	batchSize = 500,
	now = new Date(),
}: {
	batchSize?: number;
	now?: Date;
} = {}): Promise<{ buckets: number; created: number; scanned: number }> {
	let created = 0;
	let scanned = 0;
	let earliest: Date | null = null;
	let batch: SoldListing[] = [];
	const flush = async () => {
		created += await insertMissing(batch);
		batch = [];
	};
	const cursor = MarketListingModel.find(
		{ status: "sold" },
		{
			buyerId: 1,
			closedAt: 1,
			forItems: 1,
			itemId: 1,
			price: 1,
			sellerId: 1,
			updatedAt: 1,
		}
	)
		.lean<SoldListing>()
		.cursor();
	for await (const listing of cursor) {
		scanned += 1;
		if (!listing.buyerId) {
			continue;
		}
		const soldAt = listing.closedAt ?? listing.updatedAt ?? now;
		if (!earliest || soldAt < earliest) {
			earliest = soldAt;
		}
		batch.push(listing);
		if (batch.length >= batchSize) {
			await flush();
		}
	}
	await flush();
	const rolled = earliest
		? await rollupDailyBuckets(now, { maxDays: 5000, since: earliest })
		: { buckets: 0 };
	clearCache("market:");
	return { buckets: rolled.buckets, created, scanned };
}
