// Data shapes of the auction house and the stall shelves. The auctions are the
// server's own (`@hype/contracts/auctions`): money is integer cents, dates are
// ISO strings.
import type { Auction } from "@hype/contracts/auctions";

import type { Listing } from "@/components/market/types";

export type {
	Auction,
	AuctionBid,
	AuctionDetail,
	AuctionList,
	PlaceBidBody,
	StartAuctionBody,
} from "@hype/contracts/auctions";

export type { MarketViewer } from "@/components/market/item-market/types";

/** What sits on one shelf of the viewer's stall. */
export type StallEntry =
	{ kind: "auction"; auction: Auction } | { kind: "listing"; listing: Listing };
