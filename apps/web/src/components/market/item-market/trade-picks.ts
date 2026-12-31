import type { TradeOptions } from "./types";

type Want = TradeOptions["wants"][number];

/** The copies the viewer chose for one listing, per wanted item. */
export interface TradePicks {
	byItem: Record<string, string[]>;
	listingId: string | null;
}

export const NO_PICKS: TradePicks = { byItem: {}, listingId: null };

/** The choices made for this listing: those of another one do not count. */
export const picksFor = (
	picks: TradePicks,
	listingId: string | null
): TradePicks["byItem"] =>
	picks.listingId === listingId ? picks.byItem : NO_PICKS.byItem;

/**
 * The copies given for one want: the viewer's pick without what they no
 * longer have, else the default.
 */
export function givenFor(
	want: Pick<Want, "copies" | "item" | "picked">,
	byItem: TradePicks["byItem"]
): string[] {
	const chosen = byItem[want.item.id];
	if (!chosen) {
		return want.picked;
	}
	const owned = new Set(want.copies.map((copy) => copy.inventoryItemId));
	return chosen.filter((id) => owned.has(id));
}
