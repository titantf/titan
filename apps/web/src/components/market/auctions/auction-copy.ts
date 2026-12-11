// The words of the auction page and its forms, as pure functions of the
// auction and the numbers, so they can be tested and the server render and
// the browser print the same thing.
import { countLabel, formatCredits } from "@/lib/format";
import type {
	AuctionPhase,
	BidProblem,
	StartProblem,
	ViewerState,
} from "./auction-rules";
import { AUCTION_RULES, minIncrement } from "./auction-rules";
import type { Auction } from "./types";

/** The words around the big price for each stage of the auction. */
export function bidCopy(
	auction: Auction,
	state: ViewerState,
	phase: AuctionPhase
): { label: string; note: string } {
	if (auction.currentBid === null) {
		return {
			label: "Starting price",
			note: phase === "ended" ? "No bids" : "No bids yet",
		};
	}
	const bids = countLabel(auction.bidCount, "bid");
	const who = auction.viewer?.leading ? "you" : `Bidder ${auction.leader ?? 1}`;
	if (phase === "ended") {
		return {
			label: state === "sold" ? "Sold for" : "Winning bid",
			note: `${bids}, ${who} won`,
		};
	}
	return {
		label: "Current bid",
		note: `${bids}, ${who} ${who === "you" ? "lead" : "leads"}`,
	};
}

/** Why a bid cannot be placed, under the amount field. */
export function bidProblemText(
	problem: BidProblem,
	numbers: { credits: number; hold: number; min: number }
): string {
	switch (problem) {
		case "ended":
			return "This auction has ended.";
		case "own":
			return "You cannot bid on your own auction.";
		case "invalid":
			return "Enter a bid in dollars, like 12.50.";
		case "low":
			return `Bid ${formatCredits(numbers.min)} or more.`;
		default:
			return `You have ${formatCredits(numbers.credits)}. This bid needs ${formatCredits(numbers.hold)}.`;
	}
}

/** Why an auction cannot start, under the field that is wrong. */
export function startProblemText(
	problem: StartProblem,
	start: number | null,
	cap: number | null
): string {
	switch (problem) {
		case "start-low":
			return `Enter a start price of ${formatCredits(AUCTION_RULES.minStartCents)} or more.`;
		case "buyout-low":
			return `The buyout has to be ${formatCredits((start ?? 0) + minIncrement(start ?? 0))} or more: one bid above the start price.`;
		default:
			return `This item can go for ${formatCredits(cap ?? 0)} at most.`;
	}
}
