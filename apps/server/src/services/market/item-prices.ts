// What titan items are worth, for the trade posts that show them (#1375): the
// median of an item's sales of the last 7 days, else the lowest price it is
// listed at. Cached per item under the Market's own cache keys, so a sale or
// a new listing clears it.
import type { MarketPrice } from "@hype/contracts/trade-posts";
import { MarketListingModel, MarketSaleModel } from "@hype/db";

import { cached } from "../stats/cache";
import { type Id, type ObjectId, toObjectId } from "./common";
import { DAY_MS, median } from "./price-math";
import { itemCache } from "./settlement";

const PRICE_TTL_MS = 5 * 60_000;
const SALES_WINDOW_DAYS = 7;

/** Reads the prices of these items in two queries. */
async function readPrices(
	ids: readonly string[]
): Promise<Map<string, MarketPrice>> {
	const itemId = { $in: ids.map((id) => toObjectId(id)) };
	const [sales, listings] = await Promise.all([
		MarketSaleModel.aggregate<{ _id: ObjectId; prices: number[] }>([
			{
				$match: {
					excluded: null,
					itemId,
					price: { $gt: 0 },
					soldAt: { $gte: new Date(Date.now() - SALES_WINDOW_DAYS * DAY_MS) },
				},
			},
			{ $group: { _id: "$itemId", prices: { $push: "$price" } } },
		]),
		MarketListingModel.aggregate<{ _id: ObjectId; price: number }>([
			{
				$match: {
					forItems: { $ne: true },
					itemId,
					price: { $gt: 0 },
					status: "active",
				},
			},
			{ $group: { _id: "$itemId", price: { $min: "$price" } } },
		]),
	]);
	const prices = new Map<string, MarketPrice>();
	for (const { _id, price } of listings) {
		prices.set(String(_id), { cents: price, source: "listing" });
	}
	for (const { _id, prices: sold } of sales) {
		const cents = median(sold);
		if (cents) {
			prices.set(String(_id), { cents, source: "sales" });
		}
	}
	return prices;
}

/** The Market prices of these items by item id; one nobody knows is left out. */
export async function marketPrices(
	itemIds: readonly Id[]
): Promise<Map<string, MarketPrice>> {
	const ids = [...new Set(itemIds.map(String))];
	const missing: string[] = [];
	let batch: Promise<Map<string, MarketPrice>> | undefined;
	const found = await Promise.all(
		ids.map((id) =>
			cached(itemCache(id, "price"), PRICE_TTL_MS, async () => {
				missing.push(id);
				// Starts once every item that is not cached has added itself.
				batch ??= Promise.resolve().then(() => readPrices(missing));
				return (await batch).get(id) ?? null;
			})
		)
	);
	return new Map(
		ids.flatMap((id, index) => {
			const price = found[index];
			return price ? [[id, price] as const] : [];
		})
	);
}
