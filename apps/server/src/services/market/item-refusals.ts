// Why a copy cannot leave its owner, in words for the clients: the sell, offer
// and trade post pickers grey the copy out with it, and the item window
// disables "List on Market". The rules are in ./tradable.ts; the item gateway
// enforces them.
import type { ItemHold } from "@hype/contracts/item-hold";
import type { MoveRefusals } from "@hype/contracts/market";
import { StoreItemModel } from "@hype/db";

import type { Id, ObjectId } from "./common";
import { holdTextFor } from "./item-hold";
import { type ItemMove, moveRefusal, type TradableDef } from "./tradable";

const MOVES: readonly ItemMove[] = ["gift", "market", "trade"];

/** The refused moves of one item with their reason; undefined when none is. */
export function moveRefusals(def: TradableDef): MoveRefusals | undefined {
	const refused: MoveRefusals = {};
	for (const move of MOVES) {
		const reason = moveRefusal(def, move);
		if (reason) {
			refused[move] = reason;
		}
	}
	return Object.keys(refused).length > 0 ? refused : undefined;
}

/** `refused` with the moves a copy on hold (#483) cannot make either. */
export function withHold(
	refused: MoveRefusals | undefined,
	hold: ItemHold | null,
	toOwner: boolean
): MoveRefusals | undefined {
	if (!hold) {
		return refused;
	}
	const text = holdTextFor(hold, toOwner);
	return { gift: text, market: text, trade: text, ...refused };
}

const CANT_TRADE = "This item can't be traded any more.";
const CANT_SELL = "This item can't be sold on the Market any more.";

/**
 * The line of an open listing (or of an item's page) whose item was switched
 * off since, undefined while it can be sold. A listing that asks for items is
 * a trade too.
 */
export function stoppedListing(
	refused: MoveRefusals | undefined,
	forItems = false
): string | undefined {
	if (!(refused?.market || (forItems && refused?.trade))) {
		return;
	}
	return refused.trade ? CANT_TRADE : CANT_SELL;
}

/** The same for an item on a trade post. */
export const stoppedPostItem = (
	refused: MoveRefusals | undefined
): string | undefined => (refused?.trade ? CANT_TRADE : undefined);

/** `moveRefusals` by store item id, only of the items that have one. */
export async function loadMoveRefusals(
	itemIds: readonly Id[]
): Promise<Map<string, MoveRefusals>> {
	const ids = [...new Set(itemIds.map(String))];
	const out = new Map<string, MoveRefusals>();
	if (ids.length === 0) {
		return out;
	}
	const defs = await StoreItemModel.find(
		{ _id: { $in: ids } },
		{ function: 1, isGiftable: 1, isMarketable: 1, isTradable: 1, type: 1 }
	).lean<(TradableDef & { _id: ObjectId })[]>();
	for (const def of defs) {
		const refused = moveRefusals(def);
		if (refused) {
			out.set(String(def._id), refused);
		}
	}
	return out;
}
