/**
 * The auction house, page by page: every running auction and the viewer's two
 * lists, each with an address of its own. The one list behind the pages
 * (app/(site)/market/auctions) and the buttons between them. Plain module:
 * the server reads it too.
 */
import type { Route } from "next";

import type { Keep } from "@/lib/kept-choices";

export const AUCTION_VIEWS = {
	all: {
		description:
			"Bid credits on items that are up for auction. A bid is held until someone outbids you, and a late bid adds time.",
		label: "All auctions",
		path: "/market/auctions",
		title: "Auctions · Market",
	},
	bids: {
		description:
			"The auctions you bid on: where you lead, where you were outbid and what you won.",
		label: "My bids",
		path: "/market/auctions/bids",
		title: "My bids · Market",
	},
	mine: {
		description: "The auctions you started and how they went.",
		label: "My auctions",
		path: "/market/auctions/mine",
		title: "My auctions · Market",
	},
} as const;

export type AuctionScope = keyof typeof AUCTION_VIEWS;

/** The order the buttons stand in. */
export const AUCTION_VIEW_LIST: readonly AuctionScope[] = [
	"all",
	"bids",
	"mine",
];

/** The auction house on the API. */
export const AUCTIONS_API = "/api/market/auctions";

/**
 * Whether the viewer may put items up. While both switches are off the API
 * answers only its two test accounts (#535), and they try exactly this. Asked
 * only after the API answered: everybody else got its 404.
 */
export const mayPutUp = (flags: {
	auctions: boolean;
	houseAuctions: boolean;
}): boolean => flags.auctions || !flags.houseAuctions;

/** The page of one auction. */
export const auctionHref = (id: string) => `/market/auctions/${id}` as Route;

/** Behind that address it opens the bid window (useHashPress). */
export const BID_HASH = "#bid";

/** The bid window of one auction, and the bid kept for it (#2057). */
export const bidPlace = (id: string) => `bid:${id}`;
export const bidKeep = (id: string, amount: number): Keep => ({
	choices: { amount },
	place: bidPlace(id),
});

/** What `pageMetadata` takes for one of the lists. */
export const auctionsSeo = (view: AuctionScope) => ({
	description: AUCTION_VIEWS[view].description,
	// Only its player sees the other two.
	noindex: view !== "all",
	path: AUCTION_VIEWS[view].path,
	title: AUCTION_VIEWS[view].title,
});
