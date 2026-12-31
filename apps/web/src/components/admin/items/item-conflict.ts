// Somebody else changed the item while the editor was open (#5795): what the
// save says it replaces, and what the refusal says is stored now.
import type {
	StaffItemFieldChange,
	StaffItemValues,
} from "@hype/contracts/staff-item-registry";

import { storedMeanwhile as storedNow } from "@/lib/edit-conflict";

/** The values the changed fields had when the editor loaded them. */
export const seenValues = (
	changes: readonly StaffItemFieldChange[]
): Partial<StaffItemValues> =>
	Object.fromEntries(
		changes.map((change) => [change.field, change.before])
	) as Partial<StaffItemValues>;

/** The stored values a 409 ITEM_CHANGED names, or null for another error. */
export const storedMeanwhile = (error: unknown) =>
	storedNow<StaffItemValues>(error, "ITEM_CHANGED");
