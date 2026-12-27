// Who owns an item, for its catalog page (#1078): every holder with a public
// profile and inventory, most copies first. Players who hide either count in
// the totals only and are never named, whoever is looking, so the answer is
// the same for everybody and can be cached.
import type {
	CatalogOwners,
	CatalogOwnersQuery,
} from "@hype/contracts/item-catalog-schemas";
import {
	InventoryItemModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";

import { itemRefFilter } from "../commerce/items";
import { loadHistoryPlayers } from "../inventory/history-players";
import { copies } from "../inventory/staff-items/owned-counts";
import { BRIEF_STALE_MS, cached } from "../stats/cache";
import { isCatalogItem } from "./list";
import { CATALOG_FIELDS, type CatalogDoc } from "./view";

type ObjectId = mongoose.Types.ObjectId;

/** How long one count of an item's owners is shared by its pages. */
const OWNERS_TTL_MS = 60_000;
/** Holders the database sends at once, and asks the profiles of at once. */
const HOLDER_CHUNK = 5000;
/** Reads of profiles that run side by side. */
const PROFILE_READS = 4;
/**
 * `hidesItems` as a query: neither the inventory nor the profile is private.
 * With `userId`, the fields of one profile index (packages/db
 * profile-indexes.ts): one more field here and every holder is opened again.
 */
const OPEN_PROFILE = {
	"settings.privateInventory": { $ne: true },
	"settings.privateProfile": { $ne: true },
} as const;
/** The cache keys of the counts (tests clear them). */
export const OWNERS_CACHE_PREFIX = "items:catalog:owners:";

interface Holder {
	_id: ObjectId;
	n: number;
}

interface Holders {
	copies: number;
	/** The holders the list may name, most copies first. */
	named: Holder[];
	owners: number;
}

/** Which holders have a public profile and inventory, as user ids. */
export async function openHolders(
	all: readonly Pick<Holder, "_id">[]
): Promise<Set<string>> {
	const chunks: ObjectId[][] = [];
	for (let start = 0; start < all.length; start += HOLDER_CHUNK) {
		chunks.push(
			all.slice(start, start + HOLDER_CHUNK).map((holder) => holder._id)
		);
	}
	const open = new Set<string>();
	for (let start = 0; start < chunks.length; start += PROFILE_READS) {
		// biome-ignore lint/performance/noAwaitInLoops: a few reads at a time
		const found = await Promise.all(
			chunks
				.slice(start, start + PROFILE_READS)
				.map((userIds) =>
					ProfileModel.find(
						{ ...OPEN_PROFILE, userId: { $in: userIds } },
						{ _id: 0, userId: 1 }
					).lean<{ userId: ObjectId }[]>()
				)
		);
		for (const profile of found.flat()) {
			open.add(String(profile.userId));
		}
	}
	return open;
}

/**
 * Everybody who holds the item. In parts (#1459): a common item has hundreds
 * of thousands of inventory rows, and reading every holder in one reply, then
 * every holder's profile in another, could take 5 s and hold up the process.
 */
async function loadHolders(itemId: ObjectId): Promise<Holders> {
	const all = await InventoryItemModel.aggregate<Holder>([
		{ $match: { itemId } },
		{ $group: { _id: "$userId", n: copies } },
		{ $sort: { n: -1, _id: 1 } },
	])
		.allowDiskUse(true)
		.option({ batchSize: HOLDER_CHUNK });
	const open = await openHolders(all);
	return {
		copies: all.reduce((sum, holder) => sum + holder.n, 0),
		named: all.filter((holder) => open.has(String(holder._id))),
		owners: all.length,
	};
}

/** One page of an item's owners by its id or legacy number, or null. */
export async function catalogOwners(
	ref: string,
	query: CatalogOwnersQuery
): Promise<CatalogOwners | null> {
	const doc = await StoreItemModel.findOne(
		itemRefFilter(ref),
		CATALOG_FIELDS
	).lean<CatalogDoc>();
	if (!(doc && isCatalogItem(doc))) {
		return null;
	}
	const itemId = doc._id as unknown as ObjectId;
	const holders = await cached(
		`${OWNERS_CACHE_PREFIX}${String(itemId)}`,
		OWNERS_TTL_MS,
		() => loadHolders(itemId),
		// Only the counts can be this old: the players of a page are read below.
		BRIEF_STALE_MS
	);
	const start = (query.page - 1) * query.limit;
	const shown = holders.named.slice(start, start + query.limit);
	// Read again for the page: whoever went private since the count is left out.
	const players = await loadHistoryPlayers(
		shown.map((holder) => holder._id),
		null
	);
	const items = shown.flatMap((holder) => {
		const player = players.get(holder._id);
		return player?.steamId ? [{ copies: holder.n, player }] : [];
	});
	return {
		...pageResult(items, holders.named.length, query),
		copies: holders.copies,
		owners: holders.owners,
	};
}
