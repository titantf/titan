// The item gateway for one unit of a row that is used, sold back or deleted.
// A row of the old site can hold several units (./old-stack.ts): the other
// units stay with their owner (#5051). Also the write that holds a row in place
// while its owner puts it on (#6699).
import { InventoryItemModel } from "@hype/db";

import { NOT_BROKEN } from "./broken";
import { endCopy, endInput } from "./item-gateway";
import type { InventoryRowLean } from "./item-gateway-rows";
import { type ItemEnd, recordItemEvents } from "./item-history";
import type { ClientSession } from "./items";
import { NOT_STACK } from "./old-stack";
import { NOT_WRAPPED } from "./wrapped";

/**
 * Write one row that matches `filter` without a change to the item. For a
 * feature that only works while its player has the item: a sale of that row at
 * the same moment then conflicts, and one of the two runs again.
 */
export async function touchUnit(
	filter: Record<string, unknown>,
	session: ClientSession
): Promise<void> {
	await InventoryItemModel.findOneAndUpdate(
		{ ...filter, ...NOT_WRAPPED, quantity: { $gt: 0 } },
		{ $set: { updatedAt: new Date() } },
		{ session }
	);
}

/**
 * Take one unit for good from the rows that match `filter`: a single copy
 * ends (`endCopy`); without one, an old stack stays, one lower. The unit that
 * leaves it gets a serial and a history of its own, so the card set badges
 * count it (#6581). Returns the unit as a row of its own, or null when nothing
 * matched.
 */
export async function endUnit(
	filter: Record<string, unknown>,
	end: ItemEnd,
	session: ClientSession,
	sort?: Record<string, 1 | -1>
): Promise<InventoryRowLean | null> {
	const single = await endCopy({ ...filter, ...NOT_STACK }, end, session, sort);
	if (single) {
		return single;
	}
	const stack = await InventoryItemModel.findOneAndUpdate(
		{ ...filter, ...NOT_BROKEN, quantity: { $gt: 1 } },
		{ $inc: { quantity: -1 } },
		{ returnDocument: "before", session, ...(sort ? { sort } : {}) }
	).lean<InventoryRowLean>();
	if (!stack) {
		return null;
	}
	const unit = { ...stack, quantity: 1 };
	await recordItemEvents([endInput({ ...unit, serial: null }, end)], session);
	return unit;
}
