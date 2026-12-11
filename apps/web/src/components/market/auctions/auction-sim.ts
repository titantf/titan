// What the server does to an auction, as pure functions, so the preview page
// can be tried by hand: a bid lands, a late bid moves the end, the buyout
// ends it, the clock settles it. Preview only; the real thing is a
// transaction on the server (held credits, refunds, the fee).
import type { InventoryEntry, MarketUser } from "@/components/market/types";

import {
	chargedBid,
	endAfterBid,
	msLeft,
	nextMinBid,
	toCents,
} from "./auction-rules";
import type { AuctionDetail, StartAuctionBody } from "./types";

const iso = (time: number) => new Date(time).toISOString();

/** The viewer's bidder number: the one they have, or the next free one. */
export function viewerNumber(a: AuctionDetail): number {
	const mine = a.bids.find((b) => b.mine);
	return mine?.bidder ?? Math.max(0, ...a.bids.map((b) => b.bidder)) + 1;
}

/** The auction after a bid of `amount` cents placed at `at`. */
export function withBid(
	a: AuctionDetail,
	bid: { amount: number; at: number; bidder: number; mine: boolean }
): AuctionDetail {
	const amount = chargedBid(bid.amount, a.buyout);
	const bought = amount === a.buyout;
	const oldEnd = Date.parse(a.endsAt);
	const newEnd = bought ? bid.at : endAfterBid(oldEnd, bid.at);
	const extended = newEnd > oldEnd;
	const bids = [
		{
			amount,
			at: iso(bid.at),
			bidder: bid.bidder,
			extendedTo: extended ? iso(newEnd) : null,
			id: `${a.id}-bid-${a.bids.length + 1}`,
			mine: bid.mine,
		},
		...a.bids,
	];
	const stake = a.viewer;
	return {
		...a,
		bidCount: bids.length,
		bidderCount: new Set(bids.map((b) => b.bidder)).size,
		bids,
		currentBid: amount,
		endsAt: iso(newEnd),
		extensions: a.extensions + (extended ? 1 : 0),
		leader: bid.bidder,
		status: bought ? "sold" : a.status,
		viewer: bid.mine
			? { isSeller: false, leading: true, myBid: amount }
			: stake && { ...stake, leading: false },
	};
}

/** Another bidder places the minimum bid (the preview's "A rival bids"). */
export function withRivalBid(a: AuctionDetail, at: number): AuctionDetail {
	const mine = viewerNumber(a);
	const others = [1, 2, 3, 4].filter((n) => n !== mine && n !== a.leader);
	return withBid(a, {
		amount: nextMinBid(a),
		at,
		bidder: others[0] ?? 1,
		mine: false,
	});
}

/** Once the clock has run out, the auction is sold or unsold. */
export function settled(a: AuctionDetail, now: number): AuctionDetail {
	if (a.status !== "active" || msLeft(a, now) > 0) {
		return a;
	}
	return { ...a, status: a.bidCount > 0 ? "sold" : "unsold" };
}

/** A new auction of `entry` by the viewer, from the start-auction form. */
export function startedAuction(
	entry: InventoryEntry,
	body: StartAuctionBody,
	now: number,
	seller: MarketUser
): AuctionDetail {
	return {
		bidCount: 0,
		bidderCount: 0,
		bids: [],
		buyout: body.buyout === "" ? null : toCents(body.buyout),
		currentBid: null,
		endsAt: iso(now + body.durationMs),
		extensions: 0,
		id: `sample-new-${entry.inventoryItemId}`,
		item: entry.item,
		leader: null,
		marketMedian: null,
		seller,
		startedAt: iso(now),
		startPrice: toCents(body.startPrice) ?? 0,
		status: "active",
		viewer: { isSeller: true, leading: false, myBid: null },
	};
}
