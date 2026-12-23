// What one listed copy carries beyond its catalogue item, read from the
// listing's `snapshot` (the inventory row the listing was made from). Pure.
//
// `favourite`, `loadoutSlot` and `paidPrice` are the seller's private state
// and are never shown; what is left is the stack size and the copy number the
// row kept from the old site. The effect of an Unusual title (#1449) is on the
// listing's `item` (./listing-views.ts).
import type { ListingAttributes } from "@hype/contracts/market-browse";

/** Stacks above this are treated as broken data and shown as a single copy. */
const MAX_STACK = 1_000_000;

export function listingAttributes(snapshot: unknown): ListingAttributes {
	const snap =
		snapshot && typeof snapshot === "object"
			? (snapshot as Record<string, unknown>)
			: {};
	const { legacyId, quantity } = snap;
	const stack =
		typeof quantity === "number" &&
		Number.isSafeInteger(quantity) &&
		quantity >= 1 &&
		quantity <= MAX_STACK
			? quantity
			: 1;
	let serial: string | null = null;
	if (typeof legacyId === "number" && Number.isSafeInteger(legacyId)) {
		serial = String(legacyId);
	} else if (typeof legacyId === "string" && legacyId.trim()) {
		serial = legacyId.trim().slice(0, 24);
	}
	return { quantity: stack, serial };
}
