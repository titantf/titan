// A player's copies of one item, plain ones before Shiny and Unusual ones.
// Sorting by those marks reads every copy they own of it, and a player can own
// thousands. The plain ones stand in the {userId, itemId, _id} index in order,
// so a list they fill is read from there and only a shorter one is sorted.
import { InventoryItemModel, type mongoose } from "@hype/db";

/** A copy that is neither Shiny nor Unusual. */
export const PLAIN = { shiny: null, unusual: null } as const;

/**
 * The first `limit` copies of `mine` (which names the player and the item) by
 * Unusual, Shiny and age: the oldest first, or the `newest`.
 */
export async function plainCopiesFirst<T>(
	mine: Record<string, unknown>,
	fields: Record<string, 1>,
	{
		limit,
		newest = false,
		session,
	}: {
		limit: number;
		newest?: boolean;
		session?: mongoose.ClientSession | null;
	}
): Promise<T[]> {
	const age = newest ? -1 : 1;
	const plain = await InventoryItemModel.find({ ...mine, ...PLAIN }, fields)
		.sort({ _id: age })
		.limit(limit)
		.session(session ?? null)
		.lean<T[]>();
	if (plain.length === limit) {
		return plain;
	}
	return await InventoryItemModel.find(mine, fields)
		.sort({ unusual: 1, shiny: 1, _id: age })
		.limit(limit)
		.session(session ?? null)
		.lean<T[]>();
}
