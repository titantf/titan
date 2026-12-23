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
import {
	hidesItems,
	loadHistoryPlayers,
	PRIVACY_FIELDS,
	type PrivacySettings,
} from "../inventory/history-players";
import { copies } from "../inventory/staff-items/facts";
import { cached } from "../stats/cache";
import { isCatalogItem } from "./list";
import { CATALOG_FIELDS, type CatalogDoc } from "./view";

type ObjectId = mongoose.Types.ObjectId;

/** How long one count of an item's owners is shared by its pages. */
const OWNERS_TTL_MS = 60_000;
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

interface PrivacyRow {
	settings?: PrivacySettings | null;
	userId: ObjectId;
}

async function loadHolders(itemId: ObjectId): Promise<Holders> {
	const all = await InventoryItemModel.aggregate<Holder>([
		{ $match: { itemId } },
		{ $group: { _id: "$userId", n: copies } },
		{ $sort: { _id: 1 } },
	]);
	const profiles = await ProfileModel.find(
		{ userId: { $in: all.map((holder) => holder._id) } },
		{ ...PRIVACY_FIELDS, userId: 1 }
	).lean<PrivacyRow[]>();
	const open = new Set(
		profiles
			.filter((profile) => !hidesItems(profile.settings))
			.map((profile) => String(profile.userId))
	);
	return {
		copies: all.reduce((sum, holder) => sum + holder.n, 0),
		named: all
			.filter((holder) => open.has(String(holder._id)))
			.sort((a, b) => b.n - a.n),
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
		() => loadHolders(itemId)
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
