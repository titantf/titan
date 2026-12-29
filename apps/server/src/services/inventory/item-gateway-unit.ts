// The item gateway for one unit of a row that is used, sold back or deleted.
// A row of the old site can hold several units (./old-stack.ts): the other
// units stay with their owner (#5051).
import { InventoryItemModel } from "@hype/db";

import { NOT_BROKEN } from "./broken";
import { endCopy } from "./item-gateway";
import type { InventoryRowLean } from "./item-gateway-rows";
import type { ItemEnd } from "./item-history";
import type { ClientSession } from "./items";
import { NOT_STACK } from "./old-stack";

/**
 * Take one unit for good from the rows that match `filter`: a single copy
 * ends (`endCopy`); without one, an old stack stays, one lower. Units inside a
 * stack are not in the item history one by one, only the end of the row is.
 * Returns the unit as a row of its own, or null when nothing matched.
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
	return stack && { ...stack, quantity: 1 };
}
