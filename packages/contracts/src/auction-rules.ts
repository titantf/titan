// The auction rules as pure maths: what the next bid costs, when a late bid
// moves the end, what the clock says and which state the viewer is in. The
// server (apps/server/src/services/market/auctions.ts) and the pages read the
// same numbers from here. Money is integer cents, time is epoch ms. No zod:
// client code imports this file.
import { MARKET_FEE_BPS } from "./market-exchange-limits";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

export const AUCTION_RULES = {
	/** How long an auction can run. The seller picks one. */
	durations: [
		{ label: "12 hours", ms: 12 * HOUR_MS },
		{ label: "1 day", ms: DAY_MS },
		{ label: "3 days", ms: 3 * DAY_MS },
		{ label: "7 days", ms: 7 * DAY_MS },
	],
	/**
	 * Anti-sniping: a bid in the last 5 minutes moves the end to 5 minutes
	 * after that bid. The same 5 minutes are the "closing" phase of the page.
	 */
	extensionMs: 5 * MINUTE_MS,
	/** A new bid beats the current one by 5%, and by 10 cents at least. */
	minIncrementCents: 10,
	minIncrementPct: 5,
	minStartCents: 10,
} as const;

/** The smallest step above `current`. */
export function minIncrement(current: number): number {
	return Math.max(
		AUCTION_RULES.minIncrementCents,
		Math.ceil((current * AUCTION_RULES.minIncrementPct) / 100)
	);
}

export interface BidLadder {
	/** The seller's "buy now" price; a bid that reaches it wins at once. */
	buyout: number | null;
	/**
	 * The item's price cap (2× shop price) when the auction started; null for
	 * an item without a shop price. No bid goes above it, so without a "buy
	 * now" price a bid that reaches the cap wins at once.
	 */
	cap: number | null;
	/** The leading bid, or null while nobody has bid. */
	currentBid: number | null;
	startPrice: number;
}

/** The bid that wins at once: "buy now", or else the price cap. */
export const winningBid = (
	a: Pick<BidLadder, "buyout" | "cap">
): number | null => a.buyout ?? a.cap;

/** The lowest bid the auction takes now. Never above the winning bid. */
export function nextMinBid(a: BidLadder): number {
	const next =
		a.currentBid === null
			? a.startPrice
			: a.currentBid + minIncrement(a.currentBid);
	const top = winningBid(a);
	return top === null ? next : Math.min(next, top);
}

/** A bid at or above the winning bid is the winning bid: nobody pays more. */
export function chargedBid(
	amount: number,
	a: Pick<BidLadder, "buyout" | "cap">
): number {
	const top = winningBid(a);
	return top !== null && amount >= top ? top : amount;
}

/** Up to three quick picks: the minimum and one or two steps above it. */
export function bidSuggestions(a: BidLadder): number[] {
	const top = winningBid(a);
	const picks: number[] = [];
	let bid = nextMinBid(a);
	for (let i = 0; i < 3; i += 1) {
		picks.push(bid);
		if (top !== null && bid >= top) {
			break;
		}
		bid = chargedBid(bid + minIncrement(bid), a);
	}
	return picks;
}

/** When the auction ends (epoch ms) after a bid placed at `bidAt`. */
export function endAfterBid(endsAt: number, bidAt: number): number {
	return endsAt - bidAt <= AUCTION_RULES.extensionMs
		? bidAt + AUCTION_RULES.extensionMs
		: endsAt;
}

/** The fee kept from a sale: the market's own rate (0 while it has no fee). */
export function feeOf(price: number): number {
	return Math.floor((price * MARKET_FEE_BPS) / 10_000);
}

/** What the seller gets for a sale at `price`. */
export const payoutOf = (price: number): number => price - feeOf(price);

const PRICE_RE = /^\d+(\.\d{1,2})?$/;

/** "12.50" → 1250. Null for anything that is not a price in whole cents. */
export function toCents(text: string): number | null {
	const trimmed = text.trim();
	if (!PRICE_RE.test(trimmed)) {
		return null;
	}
	return Math.round(Number(trimmed) * 100);
}

/** 1250 → "12.50", for a price input. */
export const toInput = (cents: number): string => (cents / 100).toFixed(2);

/** `upcoming`: a Titan auction before its start (./house-auction-rules.ts). */
export type AuctionPhase = "upcoming" | "open" | "closing" | "ended";
export const AUCTION_STATUSES = [
	"active",
	"sold",
	"unsold",
	"cancelled",
] as const;
export type AuctionStatus = (typeof AUCTION_STATUSES)[number];

/** What the server says about the signed-in viewer and one auction. */
export interface ViewerStake {
	isSeller: boolean;
	leading: boolean;
	/** The viewer's highest bid here. Held only while `leading`. */
	myBid: number | null;
}

/** The fields of an auction the state maths reads (see `./auctions.ts`). */
export interface AuctionFacts {
	bidCount: number;
	/** ISO date of the current end, late-bid extensions included. */
	endsAt: string;
	/** ISO date of the start; it lies ahead for an upcoming auction. */
	startedAt?: string;
	status: AuctionStatus;
	/** Null when signed out. */
	viewer: ViewerStake | null;
}

/** Milliseconds until the end; 0 once it is over or no longer active. */
export function msLeft(
	a: Pick<AuctionFacts, "endsAt" | "status">,
	now: number
): number {
	return a.status === "active" ? Math.max(0, Date.parse(a.endsAt) - now) : 0;
}

/** Milliseconds until an active auction starts; 0 once it takes bids. */
export function msUntilStart(
	a: Pick<AuctionFacts, "startedAt" | "status">,
	now: number
): number {
	return a.status === "active" && a.startedAt
		? Math.max(0, Date.parse(a.startedAt) - now)
		: 0;
}

/** `closing` is the last 5 minutes, where every bid moves the end. */
export function auctionPhase(
	a: Pick<AuctionFacts, "endsAt" | "startedAt" | "status">,
	now: number
): AuctionPhase {
	const left = msLeft(a, now);
	if (left <= 0) {
		return "ended";
	}
	if (msUntilStart(a, now) > 0) {
		return "upcoming";
	}
	return left <= AUCTION_RULES.extensionMs ? "closing" : "open";
}

/** Share of the closing window that is left, 0 to 1 (the draining bar). */
export function closingShare(left: number): number {
	return Math.min(1, Math.max(0, left / AUCTION_RULES.extensionMs));
}

/**
 * Where the viewer stands. While the auction runs: seller, leading, outbid,
 * watching (signed in, no bid) or guest. Before the start: seller, or upcoming
 * for everyone else. After the end: sold and unsold for the seller, won and
 * lost for bidders, over for everyone else.
 */
export type ViewerState =
	| "cancelled"
	| "guest"
	| "leading"
	| "lost"
	| "outbid"
	| "over"
	| "seller"
	| "sold"
	| "unsold"
	| "upcoming"
	| "watching"
	| "won";

function endedState(a: AuctionFacts): ViewerState {
	const stake = a.viewer;
	if (stake?.isSeller) {
		return a.bidCount > 0 ? "sold" : "unsold";
	}
	if (stake?.leading) {
		return "won";
	}
	return stake && stake.myBid !== null ? "lost" : "over";
}

export function viewerState(a: AuctionFacts, now: number): ViewerState {
	if (a.status === "cancelled") {
		return "cancelled";
	}
	const phase = auctionPhase(a, now);
	if (phase === "ended") {
		return endedState(a);
	}
	const stake = a.viewer;
	if (stake?.isSeller) {
		return "seller";
	}
	if (phase === "upcoming") {
		return "upcoming";
	}
	if (!stake) {
		return "guest";
	}
	if (stake.leading) {
		return "leading";
	}
	return stake.myBid === null ? "watching" : "outbid";
}

/**
 * Credits a bid takes from the balance now. The leader who raises pays only
 * the difference: the earlier bid is already held.
 */
export function holdForBid(amount: number, stake: ViewerStake | null): number {
	const held = stake?.leading ? (stake.myBid ?? 0) : 0;
	return Math.max(0, amount - held);
}

export type BidProblem =
	"early" | "ended" | "funds" | "invalid" | "low" | "own";

/** Why a bid of `amount` cents is refused, or null when it can be placed. */
export function bidProblem({
	amount,
	auction,
	credits,
	now,
}: {
	amount: number | null;
	auction: AuctionFacts & BidLadder;
	/** Spendable credits of the viewer. */
	credits: number;
	now: number;
}): BidProblem | null {
	const phase = auctionPhase(auction, now);
	if (phase === "ended") {
		return "ended";
	}
	if (auction.viewer?.isSeller) {
		return "own";
	}
	if (phase === "upcoming") {
		return "early";
	}
	if (amount === null) {
		return "invalid";
	}
	if (amount < nextMinBid(auction)) {
		return "low";
	}
	const charged = chargedBid(amount, auction);
	return holdForBid(charged, auction.viewer) > credits ? "funds" : null;
}

export type StartProblem =
	"buyout-cap" | "buyout-low" | "start-cap" | "start-low";

/**
 * Checks the prices of a new auction. `cap` is the item's listing price cap
 * (2× shop price) or null; the buyout has to leave room for one bid.
 */
export function startProblems({
	startPrice,
	buyout,
	cap,
}: {
	startPrice: number | null;
	buyout: number | null;
	cap: number | null;
}): { buyout: StartProblem | null; startPrice: StartProblem | null } {
	let start: StartProblem | null = null;
	if (startPrice === null || startPrice < AUCTION_RULES.minStartCents) {
		start = "start-low";
	} else if (cap !== null && startPrice > cap) {
		start = "start-cap";
	}
	let out: StartProblem | null = null;
	if (buyout !== null && cap !== null && buyout > cap) {
		out = "buyout-cap";
	} else if (
		buyout !== null &&
		startPrice !== null &&
		buyout < startPrice + minIncrement(startPrice)
	) {
		out = "buyout-low";
	}
	return { buyout: out, startPrice: start };
}

/**
 * Bidders have no names in public, only a number per auction in the order of
 * their first bid. The viewer reads "You".
 */
export const bidderLabel = (bidder: number, mine: boolean): string =>
	mine ? "You" : `Bidder ${bidder}`;
