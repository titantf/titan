// Sample auctions for the preview page (/auctions-preview): made-up bids
// that follow the real rules, the same on the server and in the browser.
import { listingCap } from "@/components/market/browse/price-words";

import { DAY_MS, MINUTE_MS, minIncrement } from "./auction-rules";
import { iso, SAMPLE_SELLER, SELLERS } from "./sample-items";
import type { Spec } from "./sample-specs";
import { SPECS } from "./sample-specs";
import type { AuctionBid, AuctionDetail } from "./types";

/** Small seeded generator (Lehmer): the server and the browser draw the same. */
function seeded(seed: number) {
	let state = seed % 2_147_483_647;
	return () => {
		state = (state * 48_271) % 2_147_483_647;
		return state / 2_147_483_647;
	};
}

/** The viewer is always bidder 2 in the samples they bid on. */
const VIEWER_NUMBER = 2;

function bidderOrder(spec: Spec, rand: () => number): number[] {
	const count = Math.max(spec.bidders ?? 3, 2);
	const stake = spec.stake ?? "none";
	const pool = Array.from({ length: count }, (_, i) => i + 1).filter(
		(n) => stake === "leading" || stake === "outbid" || n !== VIEWER_NUMBER
	);
	const order: number[] = [];
	for (let i = 0; i < spec.bids; i += 1) {
		const options = pool.filter((n) => n !== order.at(-1));
		order.push(options[Math.floor(rand() * options.length)] ?? 1);
	}
	// The end of the ladder decides who leads.
	if (stake === "leading") {
		order[order.length - 1] = VIEWER_NUMBER;
		if (order.at(-2) === VIEWER_NUMBER) {
			order[order.length - 2] = 1;
		}
	}
	if (stake === "outbid" && order.length > 1) {
		order[order.length - 2] = VIEWER_NUMBER;
		order[order.length - 1] = 1;
	}
	return order;
}

/** The bids of one sample, oldest first: each beats the last by the rules. */
function ladder(
	spec: Spec,
	time: { lastBidAt: number; startedAt: number },
	rand: () => number
): AuctionBid[] {
	const stake = spec.stake ?? "none";
	const extensions = spec.extensions ?? 0;
	const order = bidderOrder(spec, rand);
	const span = time.lastBidAt - 20 * MINUTE_MS - time.startedAt;
	const bids: AuctionBid[] = [];
	let amount = spec.start;
	for (let i = 0; i < spec.bids; i += 1) {
		if (i > 0) {
			amount += minIncrement(amount) + Math.floor(rand() * 4) * 5;
		}
		const fromEnd = spec.bids - 1 - i;
		const late = fromEnd < extensions;
		const at = late
			? time.lastBidAt - fromEnd * 3.4 * MINUTE_MS
			: time.startedAt + ((i + 1) / (spec.bids + 1)) * span;
		bids.push({
			amount,
			at: iso(at),
			bidder: order[i] ?? 1,
			extendedTo: late ? iso(at + 5 * MINUTE_MS) : null,
			id: `${spec.id}-bid-${i + 1}`,
			mine:
				order[i] === VIEWER_NUMBER && stake !== "none" && stake !== "seller",
		});
	}
	return bids;
}

/**
 * The seller's buyout, or the item's price cap (2× shop price) when that is
 * lower or there is none: bids stop at the cap.
 */
function buyoutOf(spec: Spec): number | null {
	const cap = listingCap(spec.item.price);
	if (cap === null) {
		return spec.buyout ?? null;
	}
	return Math.min(spec.buyout ?? cap, cap);
}

/** One sample auction with a bid ladder that follows the rules. */
function build(spec: Spec, now: number, index: number): AuctionDetail {
	const rand = seeded(20_261_130 + index * 7919);
	const stake = spec.stake ?? "none";
	const ended = spec.left <= 0;
	const endsAt = now + spec.left;
	const startedAt = Math.min(now, endsAt) - (0.4 + rand()) * 2 * DAY_MS;
	const extensions = spec.extensions ?? 0;
	// A late bid put the end 5 minutes after itself.
	const lastBidAt =
		extensions > 0
			? endsAt - 5 * MINUTE_MS
			: Math.min(now, endsAt) - (6 + rand() * 40) * MINUTE_MS;
	const bids = ladder(spec, { lastBidAt, startedAt }, rand).reverse();
	const mine = bids.find((b) => b.mine);
	let status: AuctionDetail["status"] = "active";
	if (ended) {
		status = bids.length > 0 ? "sold" : "unsold";
	}
	return {
		bidCount: bids.length,
		bidderCount: new Set(bids.map((b) => b.bidder)).size,
		bids,
		buyout: buyoutOf(spec),
		currentBid: bids[0]?.amount ?? null,
		endsAt: iso(endsAt),
		extensions,
		id: spec.id,
		item: spec.item,
		leader: bids[0]?.bidder ?? null,
		marketMedian: spec.median ?? null,
		seller:
			stake === "seller"
				? SAMPLE_SELLER
				: (SELLERS[index % SELLERS.length] ?? SAMPLE_SELLER),
		startedAt: iso(startedAt),
		startPrice: spec.start,
		status,
		viewer: {
			isSeller: stake === "seller",
			leading: stake === "leading",
			myBid: mine?.amount ?? null,
		},
		winner: ended && stake === "seller" && bids.length > 0 ? SELLERS[2] : null,
	};
}
/** Every sample auction at `now` (pass the same value on both sides). */
export const sampleAuctions = (now: number): AuctionDetail[] =>
	SPECS.map((spec, index) => build(spec, now, index));
