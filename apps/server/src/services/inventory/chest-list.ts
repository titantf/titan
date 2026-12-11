// The caller's unopened chests (load_chests.php), one page at a time. One
// account can hold thousands of chests, so the list is ordered on the small
// inventory rows (id, item, favourite) and only the asked page is turned into
// full item views.
import type { ChestList } from "@hype/contracts/inventory";
import type { mongoose } from "@hype/db";
import { InventoryItemModel, StoreItemModel } from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";
import type { ItemDefView, StoreItemLike } from "./catalog";
import { isChestFunction, toItemDefView } from "./catalog";

type Id = string | mongoose.Types.ObjectId;

const CHEST_FN_RE = /chest/iu;

interface OwnedChest {
	def: ItemDefView;
	favourite: boolean;
	id: string;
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
		{ itemId: { $in: chests.map((i) => i._id) }, userId },
		{ _id: 1, favourite: 1, itemId: 1 }
	)
		.sort({ _id: 1 })
		.lean();
	return rows
		.map((row) => ({
			def: defs.get(String(row.itemId)) as ItemDefView,
			favourite: row.favourite,
			id: String(row._id),
		}))
		.sort(
			(a, b) =>
				a.def.name.localeCompare(b.def.name) ||
				a.def.quality.localeCompare(b.def.quality)
		);
}

/**
 * One page of the caller's chests and how many there are in all. Without a
 * `limit` the whole list comes back as one page (web bundles from before the
 * paging still ask that way).
 */
export async function listChests(
	userId: Id,
	{ limit, page = 1 }: { limit?: number; page?: number } = {}
): Promise<ChestList> {
	const all = await ownedChests(userId);
	const size = limit ?? Math.max(1, all.length);
	const start = (page - 1) * size;
	const items = all
		.slice(start, start + size)
		.map(({ def, favourite, id }) => ({ ...def, count: 1, favourite, id }));
	return pageResult(items, all.length, { limit: size, page });
}

/**
 * Ids of the chests "Unbox N" opens next: the first `count` in list order
 * after the first `skip` (chests that failed earlier in the same run stay at
 * the front of the list, so the caller skips them).
 */
export async function nextChestIds(
	userId: Id,
	count: number,
	skip = 0
): Promise<string[]> {
	const all = await ownedChests(userId);
	return all.slice(skip, skip + count).map((chest) => chest.id);
}
