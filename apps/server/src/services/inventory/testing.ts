// Test helper: `grantItems` with a default cause, for suites that only need
// "this player owns one". Production code must name the cause itself
// (`GrantOptions.cause` is required), so this file is imported by tests only.
import type { mongoose } from "@hype/db";

import type { ItemCause } from "./item-history";
import type { Owner } from "./items";
import { grantItems as grantWithCause } from "./items";

type ObjectId = mongoose.Types.ObjectId;

/** Cause used when a test does not care how the copy came to exist. */
export const TEST_CAUSE: ItemCause = { origin: "unknown" };

export function grantItems(
	owner: Owner,
	itemId: string | ObjectId,
	quantity = 1,
	session?: mongoose.ClientSession,
	options: { cause?: ItemCause; paidPrice?: number } = {}
): Promise<ObjectId[]> {
	return grantWithCause(owner, itemId, quantity, session, {
		cause: options.cause ?? TEST_CAUSE,
		paidPrice: options.paidPrice,
	});
}
