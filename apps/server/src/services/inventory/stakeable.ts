// The inventory rows a player can put into a game, a giveaway, the lottery
// or a mystery box: every copy they own that is not a favourite (favourites
// are protected, as they are from selling, listing and deleting). One read
// for the three pickers
// (casino, coinflip, mystery box), so they always offer the same rows that
// `holdItems` (./holds.ts) accepts.
import {
	InventoryItemModel,
	itemSearchFilter,
	type mongoose,
	StoreItemModel,
} from "@hype/db";

import { type ItemMove, refusedItemIds } from "../market/tradable";
import { medalItemIds } from "../medals/locked";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;

/**
 * Rows a picker loads at most (the newest ones). The lottery and giveaway
 * picker has no such cut: it pages (services/casino/stake-list.ts).
 */
export const STAKE_LIST_MAX = 2000;

export interface StakeableRow {
	_id: ObjectId;
	itemId: ObjectId;
	steamId?: string | null;
	userId: ObjectId;
}

/**
 * The items a stake picker leaves out: medals (#769) and items whose switch
 * refuses `move` (#530). A mystery box is sold, so its move is `market`.
 */
export async function unstakeableItemIds(
	move: ItemMove = "trade"
): Promise<ObjectId[]> {
	const [medals, refused] = await Promise.all([
		medalItemIds(),
		refusedItemIds(move),
	]);
	return [...medals, ...refused];
}

/**
 * What makes one of the user's rows stakeable. `locked`: the ids of the items
 * that are never staked (`unstakeableItemIds`).
 */
export const stakeableFilter = (
	userId: Id,
	locked: readonly ObjectId[] = []
) => ({
	favourite: { $ne: true },
	...(locked.length > 0 ? { itemId: { $nin: [...locked] } } : {}),
	// An empty stack is no copy (an imported row may have no quantity).
	quantity: { $not: { $lt: 1 } },
	userId,
});

/**
 * The user's stakeable inventory rows, newest first. With `ids`: only those
 * of the given rows that are theirs (a quote before the stake). An old stack
 * is one row; a stake takes one unit of it.
 */
export async function stakeableRows(
	userId: Id,
	ids?: readonly Id[],
	move: ItemMove = "trade",
	max = STAKE_LIST_MAX
): Promise<StakeableRow[]> {
	const locked = await unstakeableItemIds(move);
	return await InventoryItemModel.find(
		{
			...(ids ? { _id: { $in: ids } } : {}),
			...stakeableFilter(userId, locked),
		},
		{ itemId: 1, steamId: 1, userId: 1 }
	)
		.sort({ _id: -1 })
		.limit(max)
		.lean<StakeableRow[]>();
}

/**
 * The stakeable rows a picker searches: the newest ones and, when the player
 * has more than one list holds, the older copies of the items `search` finds,
 * so a search looks through the whole inventory (#1744).
 */
export async function searchedStakeableRows(
	userId: Id,
	search: string | undefined,
	move: ItemMove = "trade",
	max = STAKE_LIST_MAX
): Promise<StakeableRow[]> {
	const newest = await stakeableRows(userId, undefined, move, max);
	const oldest = newest.at(-1);
	if (!(search?.trim() && oldest) || newest.length < max) {
		return newest;
	}
	const [locked, found] = (await Promise.all([
		unstakeableItemIds(move),
		StoreItemModel.distinct("_id", itemSearchFilter(search)),
	])) as [ObjectId[], ObjectId[]];
	const older = await InventoryItemModel.find(
		{
			...stakeableFilter(userId),
			_id: { $lt: oldest._id },
			itemId: { $in: found, $nin: locked },
		},
		{ itemId: 1, steamId: 1, userId: 1 }
	)
		.sort({ _id: -1 })
		.limit(max)
		.lean<StakeableRow[]>();
	return [...newest, ...older];
}

/** The rows a new bundle can hold: not the wrapped presents, buyers see it all. */
export async function boxableRows(
	userId: Id,
	search?: string
): Promise<StakeableRow[]> {
	const [rows, presents] = await Promise.all([
		searchedStakeableRows(userId, search, "market"),
		// Written as the small index of presents is (@hype/db inventory-indexes.ts):
		// a filter on `wrap` itself read every copy of the backpack.
		InventoryItemModel.distinct("_id", {
			userId,
			"wrap.by": { $type: "objectId" as const },
		}),
	]);
	const wrapped = new Set(presents.map(String));
	return rows.filter((row) => !wrapped.has(String(row._id)));
}
