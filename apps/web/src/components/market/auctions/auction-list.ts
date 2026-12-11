import { plainText } from "@hype/contracts/colour-codes";
// Pure helpers of the auction lists: filter, sort, the viewer's own rows and
// the one-line note of a row. No clock of their own: `now` comes in.
import { formatCredits } from "@/lib/format";
import type { ViewerState } from "./auction-rules";
import {
	AUCTION_RULES,
	feeOf,
	HOUR_MS,
	msLeft,
	nextMinBid,
	payoutOf,
	viewerState,
} from "./auction-rules";
import type { Auction } from "./types";

export const AUCTION_FILTERS = [
	{ label: "All", value: "all" },
	{ label: "Ending soon", value: "ending" },
	{ label: "No bids", value: "no-bids" },
	{ label: "Buyout", value: "buyout" },
] as const;
export type AuctionFilter = (typeof AUCTION_FILTERS)[number]["value"];

export const AUCTION_SORTS = [
	{ label: "Ending soon", value: "ending" },
	{ label: "Newest", value: "newest" },
	{ label: "Lowest price", value: "price-low" },
	{ label: "Highest price", value: "price-high" },
	{ label: "Most bids", value: "bids" },
] as const;
export type AuctionSort = (typeof AUCTION_SORTS)[number]["value"];

/** "Ending soon" is the last hour. */
export const ENDING_SOON_MS = HOUR_MS;

/** What a bidder looks at: the leading bid, or the start price without one. */
export const priceOf = (a: Auction): number => a.currentBid ?? a.startPrice;

const ends = (a: Auction) => Date.parse(a.endsAt);

const MATCH: Record<AuctionFilter, (a: Auction, now: number) => boolean> = {
	all: () => true,
	buyout: (a) => a.buyout !== null,
	ending: (a, now) => msLeft(a, now) <= ENDING_SOON_MS,
	"no-bids": (a) => a.bidCount === 0,
};

const ORDER: Record<AuctionSort, (a: Auction, b: Auction) => number> = {
	bids: (a, b) => b.bidCount - a.bidCount || ends(a) - ends(b),
	ending: (a, b) => ends(a) - ends(b),
	newest: (a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt),
	"price-high": (a, b) => priceOf(b) - priceOf(a) || ends(a) - ends(b),
	"price-low": (a, b) => priceOf(a) - priceOf(b) || ends(a) - ends(b),
};

/** The running auctions that match, in the picked order. */
export function browseAuctions(
	auctions: Auction[],
	{
		search = "",
		filter = "all",
		quality = "",
		sort = "ending",
	}: {
		search?: string;
		filter?: AuctionFilter;
		/** Quality name, or "" for every quality. */
		quality?: string;
		sort?: AuctionSort;
	},
	now: number
): Auction[] {
	const q = search.trim().toUpperCase();
	return auctions
		.filter(
			(a) =>
				msLeft(a, now) > 0 &&
				MATCH[filter](a, now) &&
				(quality === "" || a.item.quality === quality) &&
				`${a.item.quality} ${plainText(a.item.name)}`.toUpperCase().includes(q)
		)
		.sort(ORDER[sort]);
}

/** Running auctions first, soonest end on top; then ended, newest first. */
function byUrgency(now: number) {
	return (a: Auction, b: Auction) => {
		const [leftA, leftB] = [msLeft(a, now), msLeft(b, now)];
		if (leftA > 0 && leftB > 0) {
			return leftA - leftB;
		}
		if (leftA > 0 || leftB > 0) {
			return leftA > 0 ? -1 : 1;
		}
		return ends(b) - ends(a);
	};
}

/** Auctions the viewer has bid on. */
export const myBids = (auctions: Auction[], now: number): Auction[] =>
	auctions
		.filter((a) => a.viewer && !a.viewer.isSeller && a.viewer.myBid !== null)
		.sort(byUrgency(now));

/** Auctions the viewer started. */
export const myAuctions = (auctions: Auction[], now: number): Auction[] =>
	auctions.filter((a) => a.viewer?.isSeller).sort(byUrgency(now));

/** Bids that need the viewer: outbid on an auction that still runs. */
export const outbidCount = (auctions: Auction[], now: number): number =>
	auctions.filter((a) => viewerState(a, now) === "outbid").length;

/** One line under the item name in "My bids" and "My auctions". */
export function rowNote(a: Auction, state: ViewerState): string {
	const mine = formatCredits(a.viewer?.myBid ?? 0);
	const price = formatCredits(priceOf(a));
	switch (state) {
		case "leading":
			return `Your bid of ${mine} is held`;
		case "outbid":
			return `Your ${mine} came back. Next bid from ${formatCredits(nextMinBid(a))}`;
		case "won":
			return `You paid ${price}. The item is in your inventory`;
		case "lost":
			return `Went for ${price}. Your last bid was ${mine}`;
		case "seller":
			return a.currentBid === null
				? `No bids yet. Starts at ${price}`
				: `Leading bid ${price}. You get ${formatCredits(payoutOf(a.currentBid))} after the fee`;
		case "sold":
			return `Sold for ${price}. You got ${formatCredits(payoutOf(priceOf(a)))} after the fee`;
		case "unsold":
			return "No bids. The item is back in your inventory, no fee";
		case "cancelled":
			return "Cancelled. The item is back in your inventory";
		default:
			return a.currentBid === null ? `Starts at ${price}` : `Now ${price}`;
	}
}

/** What happened to the item and the credits, once the auction is over. */
export function resultText(auction: Auction, state: ViewerState): string {
	const bid = auction.currentBid;
	const winner = auction.winner?.name ?? `Bidder ${auction.leader ?? 1}`;
	if (state === "cancelled") {
		return "The seller cancelled this auction before anyone bid.";
	}
	if (bid === null) {
		return state === "unsold"
			? "Nobody bid. The item is back in your inventory, the shelf is free and there was no fee."
			: "This auction ended without bids. The item went back to the seller.";
	}
	const price = formatCredits(bid);
	switch (state) {
		case "won":
			return `You won with ${price}. It was paid from your held credits and the item is in your inventory.`;
		case "lost":
			return `${winner} won with ${price}. Your last bid of ${formatCredits(auction.viewer?.myBid ?? 0)} came back when you were outbid.`;
		case "sold":
			return `Sold to ${winner} for ${price}. You got ${formatCredits(payoutOf(bid))} after the ${AUCTION_RULES.feePct}% fee of ${formatCredits(feeOf(bid))}.`;
		default:
			return `${winner} won with ${price}.`;
	}
}
