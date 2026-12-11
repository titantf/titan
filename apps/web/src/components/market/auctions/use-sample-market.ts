"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { useState } from "react";
import { listingCap } from "@/components/market/browse/price-words";
import type {
	CreateListingBody,
	InventoryEntry,
	Listing,
	MarketItem,
} from "@/components/market/types";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";

import { chargedBid, holdForBid, msLeft, toCents } from "./auction-rules";
import {
	settled,
	startedAuction,
	viewerNumber,
	withBid,
	withRivalBid,
} from "./auction-sim";
import { sampleAuctions } from "./sample-auctions";
import {
	SAMPLE_SELLER,
	SAMPLE_VIEWER,
	sampleInventory,
	sampleListings,
} from "./sample-items";
import { applyExpander, expanderRefusedText, SHELF_RULES } from "./shelves";
import type {
	AuctionDetail,
	MarketViewer,
	Stall,
	StallEntry,
	StartAuctionBody,
} from "./types";
import { useNow } from "./use-now";

export type SampleViewer = "guest" | "member" | "poor";
export type SampleShelves = "cap" | "default" | "full" | "over" | "roomy";

/** Shelves and fixed-price listings of each shelf sample (2 auctions on top). */
const SHELVES: Record<SampleShelves, { listings: number; total: number }> = {
	cap: { listings: SHELF_RULES.cap - 2, total: SHELF_RULES.cap },
	default: { listings: 1, total: SHELF_RULES.base },
	full: { listings: 3, total: SHELF_RULES.base },
	over: { listings: 5, total: SHELF_RULES.base },
	roomy: { listings: 1, total: 8 },
};

const nameOf = (a: { item: { name: string; quality: string } }) =>
	`${a.item.quality} ${plainText(a.item.name)}`;

/**
 * The preview's stand-in for the server: sample auctions, credits, inventory
 * and shelves in React state, with every action of the pages working on
 * them. `now` is the page clock plus whatever the preview bar skipped.
 */
export function useSampleMarket(
	serverNow: number,
	who: SampleViewer,
	shelves: SampleShelves
) {
	const [skip, setSkip] = useState(0);
	const now = useNow(serverNow) + skip;
	const [raw, setRaw] = useState<AuctionDetail[]>(() =>
		sampleAuctions(serverNow).map((a) =>
			who === "guest" ? { ...a, viewer: null, winner: null } : a
		)
	);
	const [credits, setCredits] = useState(
		who === "poor" ? 420 : SAMPLE_VIEWER.credits
	);
	const [listings, setListings] = useState<Listing[]>(() =>
		sampleListings(serverNow, SHELVES[shelves].listings)
	);
	const [total, setTotal] = useState(SHELVES[shelves].total);
	const [inventory, setInventory] = useState<InventoryEntry[]>(sampleInventory);

	const auctions = raw.map((a) => settled(a, now));
	const viewer: MarketViewer | null =
		who === "guest" ? null : { ...SAMPLE_VIEWER, credits };
	const entries: StallEntry[] = [
		...listings.map((listing) => ({ kind: "listing" as const, listing })),
		...auctions
			.filter((a) => a.viewer?.isSeller && msLeft(a, now) > 0)
			.map((auction) => ({ auction, kind: "auction" as const })),
	];
	const stall: Stall = {
		entries,
		expanders: inventory.filter((e) => e.item.name === "Shelf Expander"),
		total,
		used: entries.length,
	};

	const change = (id: string, fn: (a: AuctionDetail) => AuctionDetail) =>
		setRaw((all) => all.map((a) => (a.id === id ? fn(a) : a)));
	const take = (inventoryItemId: string) => {
		const entry = inventory.find((e) => e.inventoryItemId === inventoryItemId);
		setInventory((all) =>
			all.filter((e) => e.inventoryItemId !== inventoryItemId)
		);
		return entry;
	};

	const giveBack = (item: MarketItem | null, id: string) => {
		if (item) {
			setInventory((all) => [
				...all,
				{ favourite: false, inventoryItemId: `sample-back-${id}`, item },
			]);
		}
	};

	return {
		auctions,
		bid(auction: AuctionDetail, amount: number) {
			const charged = chargedBid(amount, auction.buyout);
			const hold = holdForBid(charged, auction.viewer);
			const next = withBid(auction, {
				amount,
				at: now,
				bidder: viewerNumber(auction),
				mine: true,
			});
			setCredits((c) => c - hold);
			change(auction.id, () => next);
			if (next.status === "sold") {
				toast.success(
					`You bought ${nameOf(auction)} for ${formatCredits(charged)}. It is in your inventory.`
				);
				return;
			}
			const extended = next.extensions > auction.extensions;
			toast.success(
				`You lead with ${formatCredits(charged)}. It is held until someone outbids you.${extended ? " The clock is back to 5:00." : ""}`
			);
		},
		cancel(auction: AuctionDetail) {
			change(auction.id, (a) => ({ ...a, status: "cancelled" }));
			giveBack(auction.item, auction.id);
			toast.success(`${nameOf(auction)} is back in your inventory.`);
		},
		inventory,
		/** Moves the clock so that `auction` has `left` ms to go. */
		jump(auction: AuctionDetail, left: number) {
			setSkip((s) => s + msLeft(auction, now) - left);
		},
		list(body: CreateListingBody) {
			const entry = take(body.inventoryItemId);
			if (!entry) {
				return;
			}
			const price = toCents(String(body.price)) ?? 0;
			setListings((all) => [
				...all,
				{
					createdAt: new Date(now).toISOString(),
					forItems: false,
					id: `sample-listing-new-${entry.inventoryItemId}`,
					item: entry.item,
					legacyId: null,
					price,
					seller: SAMPLE_SELLER,
					viewerCanFulfil: false,
					wants: [],
				},
			]);
			toast.success(`${nameOf(entry)} was listed for ${formatCredits(price)}.`);
		},
		now,
		removeListing(listing: Listing) {
			setListings((all) => all.filter((l) => l.id !== listing.id));
			giveBack(listing.item, listing.id);
			toast.success(
				`${listing.item ? nameOf({ item: listing.item }) : "The item"} was successfully returned to your inventory.`
			);
		},
		/** Another bidder places the minimum bid; a held bid comes back. */
		rival(auction: AuctionDetail) {
			const stake = auction.viewer;
			change(auction.id, (a) => withRivalBid(a, now));
			if (stake?.leading && stake.myBid !== null) {
				setCredits((c) => c + (stake.myBid ?? 0));
				toast.warning(
					`You were outbid on ${nameOf(auction)}. ${formatCredits(stake.myBid)} is back in your balance.`
				);
			}
		},
		stall,
		start(body: StartAuctionBody) {
			const entry = take(body.inventoryItemId);
			if (!entry) {
				return;
			}
			const cap = listingCap(entry.item.price);
			const started = startedAuction(entry, body, now, SAMPLE_SELLER);
			const buyout =
				cap === null ? started.buyout : Math.min(started.buyout ?? cap, cap);
			setRaw((all) => [...all, { ...started, buyout }]);
			toast.success(`Your auction of ${nameOf(entry)} has started.`);
		},
		expand(entry: InventoryEntry) {
			const outcome = applyExpander(total, entry.item.quality);
			if (!outcome.ok) {
				toast.error(expanderRefusedText(outcome.reason));
				return;
			}
			take(entry.inventoryItemId);
			setTotal(outcome.total);
			toast.success(`Your stall now has ${outcome.total} shelves.`);
		},
		viewer,
	};
}
