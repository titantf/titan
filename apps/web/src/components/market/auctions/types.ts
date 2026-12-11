// Data shapes of the auction house and the stall shelves, as the server
// should return them. Money is integer cents, dates are ISO strings. Move
// them to `@hype/contracts/market` when the routes land.
import type {
	InventoryEntry,
	Listing,
	MarketItem,
	MarketUser,
} from "@/components/market/types";

import type { AuctionStatus, ViewerStake } from "./auction-rules";
import type { ShelfUsage } from "./shelves";

/**
 * Who is looking: null when signed out. Same shape as the market item page
 * (`item-market/types.ts`); keep one copy when the branches merge.
 */
export interface MarketViewer {
	/** Spendable credits, in cents (held bids are already taken out). */
	credits: number;
	userId: string;
}

/** One auction as a card, a row or the head of its page. */
export interface Auction {
	bidCount: number;
	/** Different players who have bid. */
	bidderCount: number;
	/** "Buy now" price, or null. Never above the item's listing price cap. */
	buyout: number | null;
	/** The leading bid, or null while nobody has bid. */
	currentBid: number | null;
	/** The current end, late-bid extensions included. */
	endsAt: string;
	/** Times a late bid moved the end. */
	extensions: number;
	id: string;
	item: MarketItem;
	/** Number of the leading bidder in this auction (names stay hidden). */
	leader: number | null;
	/** Median sale price of the item in the last 24 hours, if it has sales. */
	marketMedian?: number | null;
	seller: MarketUser;
	startedAt: string;
	startPrice: number;
	status: AuctionStatus;
	/** The viewer's part in it; null when signed out. */
	viewer: ViewerStake | null;
	/**
	 * The winner. Only sent to the seller and to the winner, after the end
	 * (today's "sold to" notification names the buyer in the same way).
	 */
	winner?: MarketUser | null;
}

/** One bid of the history, newest first. No user id, no name. */
export interface AuctionBid {
	amount: number;
	at: string;
	/** Number of the bidder in this auction, from 1, by first bid. */
	bidder: number;
	/** This bid moved the end of the auction to this time. */
	extendedTo?: string | null;
	id: string;
	/** The viewer placed it. */
	mine: boolean;
}

export interface AuctionDetail extends Auction {
	bids: AuctionBid[];
}

/** POST body of a bid: dollars as typed, like listing prices. */
export interface PlaceBidBody {
	amount: string;
}

export interface StartAuctionBody {
	/** Dollars, or "" for none. */
	buyout: string;
	durationMs: number;
	inventoryItemId: string;
	startPrice: string;
}

/** What sits on one shelf of the viewer's stall. */
export type StallEntry =
	| { kind: "auction"; auction: Auction }
	| { kind: "listing"; listing: Listing };

/** The viewer's stall: shelves, what is on them and expanders owned. */
export interface Stall extends ShelfUsage {
	entries: StallEntry[];
	/** Unused Shelf Expanders in the viewer's inventory. */
	expanders: InventoryEntry[];
}
