// The Marketplace list, one entry per item with active listings: how many,
// the lowest credit price, how many ask for items and when the newest one
// was listed. Viewer-independent, so one aggregation per process per TTL
// serves every filter, sort and page of GET /api/market/browse (./browse.ts)
// and the shelves of GET /api/market/pulse (./pulse.ts).
import { BROWSE_MAX_GROUPS } from "@hype/contracts/market-browse-limits";
import { MarketListingModel } from "@hype/db";

import { cached } from "../stats/cache";
import { type ItemView, loadItemViews, type ObjectId } from "./common";

/**
 * Starts with "market:overview": every listing write of the market package
 * clears that prefix once it settles (listings.ts, settlement.ts), so a
 * seller sees their new listing on the next read.
 */
export const BROWSE_INDEX_CACHE_KEY = "market:overview:browse";
export const BROWSE_INDEX_TTL_MS = 15_000;

export interface BrowseEntry {
	/** Active listings of the item, of both kinds. */
	count: number;
	/** Of them, the listings that ask for items. */
	forItemsCount: number;
	item: ItemView;
	/** Newest active listing, ms since epoch. */
	listedAt: number;
	/** Lowest credit price in cents; null when every listing asks for items. */
	minPrice: number | null;
}

interface GroupRow {
	_id: ObjectId;
	count: number;
	forItems: number;
	listedAt: Date | null;
	minPrice: number | null;
}

async function readBrowseIndex(): Promise<BrowseEntry[]> {
	const groups = await MarketListingModel.aggregate<GroupRow>([
		{ $match: { status: "active" } },
		{
			$group: {
				_id: "$itemId",
				count: { $sum: 1 },
				forItems: { $sum: { $cond: [{ $eq: ["$forItems", true] }, 1, 0] } },
				// Rows of the legacy import may lack createdAt: their ObjectId time.
				listedAt: { $max: { $ifNull: ["$createdAt", { $toDate: "$_id" }] } },
				// A listing that asks for items has no credit price ($min skips null).
				minPrice: {
					$min: { $cond: [{ $eq: ["$forItems", true] }, null, "$price"] },
				},
			},
		},
		// Past the cap the items with the fewest listings fall off; `_id` makes
		// the cut the same on every read.
		{ $sort: { count: -1, _id: 1 } },
		{ $limit: BROWSE_MAX_GROUPS },
	]);
	const items = await loadItemViews(groups.map((g) => g._id));
	return groups.flatMap((g) => {
		const item = items.get(String(g._id));
		if (!item) {
			return [];
		}
		return [
			{
				count: g.count,
				forItemsCount: g.forItems,
				item,
				listedAt: g.listedAt ? g.listedAt.getTime() : 0,
				minPrice: g.minPrice ?? null,
			},
		];
	});
}

/** Every item with active listings (at most BROWSE_MAX_GROUPS). */
export function browseIndex(): Promise<BrowseEntry[]> {
	return cached(BROWSE_INDEX_CACHE_KEY, BROWSE_INDEX_TTL_MS, readBrowseIndex);
}
