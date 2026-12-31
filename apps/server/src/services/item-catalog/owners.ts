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
/** Characters of a user id. */
const ID_LENGTH = 24;
/** The cache keys of the counts (tests clear them). */
export const OWNERS_CACHE_PREFIX = "items:catalog:owners:";

interface Holder {
	_id: ObjectId;
	n: number;
}

/**
 * The count of an item that the cache keeps for minutes. The holders the list
 * may name, most copies first, are one text and one list of numbers: an object
 * and an id for each of hundreds of thousands of holders took several times
 * the memory, for every item somebody looked at (#5724).
 */
export interface Holders {
	copies: number;
	/** The copies of each named holder. */
	namedCopies: number[];
	/** The user ids of the named holders, one after the other. */
	namedIds: string;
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
 * Only `part` holders are in memory as objects at a time (#5724).
 */
export async function loadHolders(
	itemId: ObjectId,
	part = HOLDER_CHUNK * PROFILE_READS
): Promise<Holders> {
	const rows = InventoryItemModel.aggregate([
		{ $match: { itemId } },
		{ $group: { _id: "$userId", n: copies } },
		{ $sort: { n: -1, _id: 1 } },
	])
		.allowDiskUse(true)
		// On the aggregate: on `.cursor()` it limits the first reply only (#2032).
		.option({ batchSize: HOLDER_CHUNK })
		.cursor<Holder>();
	const ids: string[] = [];
	const namedCopies: number[] = [];
	let total = 0;
	let owners = 0;
	let held: Holder[] = [];
	const nameHeld = async () => {
		const open = await openHolders(held);
		const named = held.filter((holder) => open.has(String(holder._id)));
		ids.push(named.map((holder) => String(holder._id)).join(""));
		for (const holder of named) {
			namedCopies.push(holder.n);
		}
		held = [];
	};
	for await (const holder of rows) {
		total += holder.n;
		owners += 1;
		held.push(holder);
		if (held.length >= part) {
			await nameHeld();
		}
	}
	await nameHeld();
	return { copies: total, namedCopies, namedIds: ids.join(""), owners };
}

/** The named holders from place `start` on, at most `limit` of them. */
function namedPage(holders: Holders, start: number, limit: number) {
	return holders.namedCopies.slice(start, start + limit).map((n, i) => {
		const at = (start + i) * ID_LENGTH;
		return { n, userId: holders.namedIds.slice(at, at + ID_LENGTH) };
	});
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
	const shown = namedPage(holders, start, query.limit);
	// Read again for the page: whoever went private since the count is left out.
	const players = await loadHistoryPlayers(
		shown.map((holder) => holder.userId),
		null
	);
	const items = shown.flatMap((holder) => {
		const player = players.get(holder.userId);
		return player?.steamId ? [{ copies: holder.n, player }] : [];
	});
	return {
		...pageResult(items, holders.namedCopies.length, query),
		copies: holders.copies,
		owners: holders.owners,
	};
}
