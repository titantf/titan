// Which copy of an item is used up first: a plain one, then one the player put in
// a trade, then a favourite (#3007, titantf/titan#5274, #5275).
import { InventoryItemModel, type mongoose } from "@hype/db";

import { tradedCopies } from "./auto-slot-rules";
import type { Id } from "./items";
import { isOwnRow, NOT_OWN } from "./own-rows";
import { isSealed } from "./time-capsule";
import { sameStack } from "./unusual-stacks";
import { NOT_WRAPPED } from "./wrapped";

/** The fields of a copy that say when its turn is. */
interface RankedCopy {
	_id: mongoose.Types.ObjectId;
	favourite?: boolean | null;
	opensAt?: Date | null;
}

/** The copy a player sent, with what makes it look like others. */
export interface UsedCopy extends RankedCopy {
	customName?: unknown;
	customText?: unknown;
	shiny?: boolean | null;
	strange?: unknown;
	unusual?: number | null;
}

/** The turn of a copy: the lowest is used first. */
export function copyRank(
	{ favourite }: { favourite?: boolean | null },
	traded: boolean
): number {
	if (favourite) {
		return 2;
	}
	return traded ? 1 : 0;
}

/** After every copy that can be used now. */
const SEALED_RANK = 3;

/**
 * The copy to use for `sent`. The game's backpack has one row for the copies
 * that are alike and sends the oldest of them, so the player did not pick it: a
 * better one of the same row is used instead. A copy with a row of its own is
 * the one the player picked.
 */
export async function copyToUse(
	userId: Id,
	item: { _id: Id; function?: string | null },
	sent: UsedCopy,
	session: mongoose.ClientSession
): Promise<string> {
	if (isOwnRow(sent)) {
		return String(sent._id);
	}
	const traded = await tradedCopies(userId, session);
	const rankOf = (copy: RankedCopy): number =>
		isSealed(item.function, copy)
			? SEALED_RANK
			: copyRank(copy, traded.has(String(copy._id)));
	let best = { copy: sent as RankedCopy, rank: rankOf(sent) };
	if (best.rank === 0) {
		return String(sent._id);
	}
	const alike = await InventoryItemModel.find(
		{
			itemId: item._id,
			userId,
			...NOT_WRAPPED,
			...NOT_OWN,
			...sameStack(sent.unusual, sent.shiny),
		},
		{ _id: 1, favourite: 1, opensAt: 1 },
		{ session }
	)
		.sort({ _id: 1 })
		.lean<RankedCopy[]>();
	for (const copy of alike) {
		const rank = rankOf(copy);
		if (rank < best.rank) {
			best = { copy, rank };
		}
	}
	return String(best.copy._id);
}
