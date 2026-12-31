// The caller's unopened chests (load_chests.php), one page at a time. One
// account can hold thousands of chests, so the list is ordered on the small
// inventory rows (id, item, favourite) and only the asked page is turned into
// full item views.
import type { ChestKind, ChestList } from "@hype/contracts/inventory";
import { InventoryItemModel, type mongoose, StoreItemModel } from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";

import { tradedCopies } from "./auto-slot-rules";
import {
	type ItemDefView,
	isChestFunction,
	type StoreItemLike,
	toItemDefView,
} from "./catalog";
import { inventoryCopies, withCopy } from "./item-copies";
import { isSealed } from "./time-capsule";
import { copyRank } from "./use-order";
import { NOT_WRAPPED } from "./wrapped";

type Id = string | mongoose.Types.ObjectId;

const CHEST_FN_RE = /chest/i;

export interface OwnedChest {
	def: ItemDefView;
	favourite: boolean;
	id: string;
	/** Can be opened now: false for a sealed Time Capsule (#935). */
	ready: boolean;
}

/** Every unopened chest of `userId`, ordered by name, quality, then age. */
async function ownedChests(userId: Id): Promise<OwnedChest[]> {
	const chestItems = await StoreItemModel.find(
		{ function: { $regex: CHEST_FN_RE } },
		null
	).lean();
	const chests = chestItems.filter((i) => isChestFunction(i.function ?? ""));
	if (chests.length === 0) {
		return [];
	}
	const defs = new Map(
		chests.map((i) => [String(i._id), toItemDefView(i as StoreItemLike)])
	);
	const rows = await InventoryItemModel.find(
		// Not the wrapped presents (#1351): they open only after unwrapping.
		{ itemId: { $in: chests.map((i) => i._id) }, userId, ...NOT_WRAPPED },
		{ _id: 1, favourite: 1, itemId: 1, opensAt: 1 }
	)
		.sort({ _id: 1 })
		.lean();
	return rows
		.map((row) => ({
			def: defs.get(String(row.itemId)) as ItemDefView,
			favourite: row.favourite,
			id: String(row._id),
			ready: !isSealed(defs.get(String(row.itemId))?.function, row),
		}))
		.sort(
			(a, b) =>
				a.def.name.localeCompare(b.def.name) ||
				a.def.quality.localeCompare(b.def.quality)
		);
}

/** Every kind of chest in `all` with its count, in list order (#1077). */
export function chestKinds(all: readonly OwnedChest[]): ChestKind[] {
	const kinds = new Map<string, ChestKind>();
	for (const { def } of all) {
		const kind = kinds.get(def.itemId);
		if (kind) {
			kind.count += 1;
			continue;
		}
		kinds.set(def.itemId, {
			count: 1,
			function: def.function,
			image: def.image,
			itemId: def.itemId,
			name: def.name,
			quality: def.quality,
		});
	}
	return [...kinds.values()];
}

/**
 * One page of the caller's chests, how many there are in all and every kind
 * that can be opened now with its count. Without a `limit` the whole list comes back as one page
 * (web bundles from before the paging still ask that way).
 */
export async function listChests(
	userId: Id,
	{ limit, page = 1 }: { limit?: number; page?: number } = {}
): Promise<ChestList> {
	const all = await ownedChests(userId);
	const size = limit ?? Math.max(1, all.length);
	const start = (page - 1) * size;
	const shown = all.slice(start, start + size);
	const copies = await inventoryCopies(
		shown.map(({ id }) => id),
		userId
	);
	const items = shown.map(({ def, favourite, id }) => ({
		...withCopy(def, copies.get(id)),
		count: 1,
		favourite,
		id,
	}));
	return {
		...pageResult(items, all.length, { limit: size, page }),
		kinds: chestKinds(all.filter((chest) => chest.ready)),
	};
}

/**
 * Ids of the chests "Unbox N" opens next: the first `count` in list order
 * after the first `skip` (chests that failed earlier in the same run stay at
 * the front of the list, so the caller skips them). With `itemId`, only
 * chests of that kind count ("open N of this kind", #1077). Chests in a trade
 * come after the others (#5275) and favourites last (#3007).
 */
export async function nextChestIds(
	userId: Id,
	count: number,
	skip = 0,
	itemId?: string
): Promise<string[]> {
	const all = (await ownedChests(userId)).filter((chest) => chest.ready);
	const pool = itemId
		? all.filter((chest) => chest.def.itemId === itemId)
		: all;
	const traded = await tradedCopies(userId, null);
	const rank = (chest: OwnedChest) => copyRank(chest, traded.has(chest.id));
	return pool
		.toSorted((a, b) => rank(a) - rank(b))
		.slice(skip, skip + count)
		.map((chest) => chest.id);
}
