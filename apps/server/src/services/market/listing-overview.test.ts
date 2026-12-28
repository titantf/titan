// The market overview (the public list, and the numbers of the Discord item
// card) has every item for sale.
// Requires the local replica set: bun test apps/server/src/services/market
import { expect, test } from "bun:test";
import { MarketListingModel, mongoose, StoreItemModel } from "@hype/db";

import { clearCache } from "../stats/cache";
import { listingOverview, OVERVIEW_CACHE_KEY } from "./listing-views";
import { setupMarketDatabase } from "./market.fixtures";

setupMarketDatabase();

test("more than 500 items for sale are all in it", async () => {
	clearCache(OVERVIEW_CACHE_KEY);
	const items = await StoreItemModel.insertMany(
		Array.from({ length: 510 }, (_, i) => ({
			name: `Trail ${i}`,
			price: 1000,
			quality: "Rare",
		}))
	);
	const sellerId = new mongoose.Types.ObjectId();
	await MarketListingModel.insertMany(
		items.map((item) => ({ itemId: item._id, price: 500, sellerId }))
	);
	const overview = await listingOverview();
	clearCache(OVERVIEW_CACHE_KEY);
	expect(new Set(overview.map((group) => group.item.id)).size).toBe(510);
}, 60_000);
