// The inventory rows a player can put into a game, a giveaway, the lottery
// or a mystery box: every copy they own that is not a favourite (favourites
// are protected, as they are from selling, listing and deleting). One read
// for the three pickers
// (casino, coinflip, mystery box), so they always offer the same rows that
// `holdItems` (./holds.ts) accepts.
import type { mongoose } from "@hype/db";
import { InventoryItemModel } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;

/** Rows a picker loads at most (the newest ones). */
export const STAKE_LIST_MAX = 2000;

export interface StakeableRow {
	_id: ObjectId;
	itemId: ObjectId;
	steamId?: string | null;
	userId: ObjectId;
}

/**
 * The user's stakeable inventory rows, newest first. With `ids`: only those
 * of the given rows that are theirs (a quote before the stake). An old stack
 * is one row; a stake takes one unit of it.
 */
export function stakeableRows(
	userId: Id,
	ids?: readonly Id[]
): Promise<StakeableRow[]> {
	return InventoryItemModel.find(
		{
			...(ids ? { _id: { $in: ids } } : {}),
			favourite: { $ne: true },
			// An empty stack is no copy (an imported row may have no quantity).
			quantity: { $not: { $lt: 1 } },
			userId,
		},
		{ itemId: 1, steamId: 1, userId: 1 }
	)
		.sort({ _id: -1 })
		.limit(STAKE_LIST_MAX)
		.lean<StakeableRow[]>();
}
