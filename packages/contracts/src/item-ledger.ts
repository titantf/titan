// A player's item ledger (GET /api/commerce/ledger/items, and the staff view
// of any player at /api/admin/ledger/:id/items): every item history entry the
// player is part of (received, gave away, listed, used up…), newest first,
// next to the currency ledger. The entries are the item ownership history
// (./item-history.ts); this file adds the ledger's grouping and the row
// shape. No zod: client components read the groups from here.
import type { HistoryEvent, HistoryItem } from "./item-history";
import type { LedgerGroup } from "./ledger";

/** The ledger groups an item entry can fall in (no item moves on the exchange). */
export const ITEM_LEDGER_GROUPS = [
	"market",
	"trades",
	"shop",
	"casino",
	"rewards",
	"gifts",
	"staff",
	"other",
] as const satisfies readonly LedgerGroup[];
export type ItemLedgerGroup = (typeof ITEM_LEDGER_GROUPS)[number];

export const isItemLedgerGroup = (
	value: string | null | undefined
): value is ItemLedgerGroup =>
	(ITEM_LEDGER_GROUPS as readonly string[]).includes(value ?? "");

/**
 * What the entry did to the player's items: `in` a copy became theirs, `out`
 * a copy left them (to another player, or used up), `none` it stayed theirs
 * (listed, held by a game) or was never theirs (the buyer of a gift, the
 * staff member who granted it).
 */
export const ITEM_LEDGER_DIRECTIONS = ["in", "out", "none"] as const;
export type ItemLedgerDirection = (typeof ITEM_LEDGER_DIRECTIONS)[number];

/** One row: the history entry as the item's own page shows it, plus the copy. */
export interface ItemLedgerRow extends HistoryEvent {
	direction: ItemLedgerDirection;
	group: ItemLedgerGroup;
	item: HistoryItem;
	serial: number;
	/** The trade offer the copy moved in, when it moved in one. */
	tradeId: string | null;
}
