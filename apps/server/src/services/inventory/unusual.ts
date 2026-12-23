// Unusual titles (#1449): the roll of a title or building title from a chest,
// the odds the chest's contents show, and the effects of copies in a trade.
// The chance is one constant (contracts/unusual-effects.ts), so the odds and
// the roll can never disagree. The copy keeps its effect id in `unusual`.
import { BUILDING_TITLE_ITEM_TYPE } from "@hype/contracts/building-titles";
import type { ChestUnusualOdds } from "@hype/contracts/chest-contents";
import { TITLE_ITEM_TYPE } from "@hype/contracts/player-titles";
import { UNUSUAL_EFFECTS } from "@hype/contracts/unusual-effect-list";
import {
	canBeUnusual,
	UNUSUAL_TITLE_CHANCE_PCT,
} from "@hype/contracts/unusual-effects";
import { InventoryItemModel, StoreItemModel } from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";

/**
 * The effect id an item from a chest comes out with, or undefined: never for
 * an item that is no title, else UNUSUAL_TITLE_CHANCE_PCT, every effect of the
 * list equally likely.
 */
export function rollUnusual(item: {
	type?: string | null;
}): number | undefined {
	if (
		!canBeUnusual(item.type) ||
		randomInt(1, 101) > UNUSUAL_TITLE_CHANCE_PCT
	) {
		return;
	}
	return UNUSUAL_EFFECTS[randomInt(0, UNUSUAL_EFFECTS.length)]?.id;
}

/** The odds for a chest that draws from `pools`; null when none holds a title. */
export async function unusualOdds(
	pools: Record<string, unknown>[]
): Promise<ChestUnusualOdds | null> {
	const title = await StoreItemModel.exists({
		$and: [
			{ $or: pools },
			{
				$or: [
					{ type: TITLE_ITEM_TYPE },
					{ type: { $regex: BUILDING_TITLE_ITEM_TYPE } },
				],
			},
		],
	});
	return title
		? { chancePct: UNUSUAL_TITLE_CHANCE_PCT, effects: UNUSUAL_EFFECTS.length }
		: null;
}

/** Copy id → effect id, for the Unusual ones of the copies `ids`. */
export async function unusualCopies(
	ids: readonly unknown[]
): Promise<Map<string, number>> {
	if (ids.length === 0) {
		return new Map();
	}
	const copies = await InventoryItemModel.find(
		{ _id: { $in: ids }, unusual: { $gt: 0 } },
		{ unusual: 1 }
	).lean();
	return new Map(copies.map((copy) => [String(copy._id), copy.unusual ?? 0]));
}
