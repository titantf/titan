// Data shapes of a live trade: two players at one table, both online. The
// rules live in trade-machine.ts (the server must enforce the same ones);
// move these shapes to `@hype/contracts/market` when the routes land.
import type { MarketItem, MarketUser } from "@/components/market/types";

/**
 * A seat at the table, named after its team colour: RED sent the invite,
 * BLU was invited. Both players see the same colour for the same person.
 */
export type Seat = "red" | "blu";

export const SEATS: readonly Seat[] = ["red", "blu"];

export const otherSeat = (seat: Seat): Seat => (seat === "red" ? "blu" : "red");

/** What one side has on the table. Credits are integer cents. */
export interface Offer {
	credits: number;
	gems: number;
	/** Inventory item ids, in the order they were put down. */
	items: string[];
}

/** A player at the table: the market user plus what the safety notes need. */
export interface TradePlayer extends MarketUser {
	/** When the account first signed in (ISO). Drives the "joined 2 days ago" note. */
	joinedAt: string;
	/** Trades this player finished, offers and live trades together. */
	tradesCompleted: number;
}

/** Where an item's estimated value comes from, best first. */
export type ValueSource = "sales" | "listing" | "shop";

/** One inventory item as the table needs it. */
export interface TradeItem {
	inventoryItemId: string;
	item: MarketItem;
	/** Why it can't be traded, shown on the tile ("Earned Flair can't be traded"). */
	lockReason?: string;
	/** False for earned and season Flair (Engineering's `flairTradeable`). */
	tradable: boolean;
	/** Estimated value in cents, null when the market has no price for it. */
	value: number | null;
	valueSource: ValueSource | null;
}

/** A line of the table's chat. */
export interface TradeMessage {
	at: number;
	id: string;
	seat: Seat;
	text: string;
}

/** The viewer's spendable balance. The other player's balance is never sent. */
export interface TradeBalance {
	/** Cents. */
	credits: number;
	gems: number;
}

/** A player who can be invited from the trading page. */
export interface InviteCandidate {
	/** What they are doing, from site presence ("Online", "In a trade"). */
	busy: boolean;
	note: string;
	user: TradePlayer;
}

/**
 * What the table needs besides the trade state: who sits where, the
 * viewer's inventory and balance, and every item either side has put down.
 */
export interface LiveTradeSession {
	balance: TradeBalance;
	/** The viewer's inventory, tradable or not. */
	inventory: TradeItem[];
	/** The viewer's inventory and everything on the table, by inventory item id. */
	items: Record<string, TradeItem | undefined>;
	players: Record<Seat, TradePlayer>;
	/** Short code both players see ("LT-4821"). */
	ref: string;
	you: Seat;
}
