"use client";

import {
	auctionPhase,
	holdForBid,
	nextMinBid,
} from "@hype/contracts/auction-rules";
import { PET_EGG_ITEM_TYPE } from "@hype/contracts/pets";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { EggOddsNote } from "@/components/pets/egg-odds-note";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { useHashPress } from "@/hooks/use-hash-press";
import { useKeptChoices } from "@/hooks/use-kept-choices";
import { AuctionHero } from "./auction-hero";
import { RulesPanel } from "./auction-howto";
import { isHouse, shownState } from "./auction-list";
import { PayoutPanel, YourBidPanel } from "./auction-side";
import { AuctionStats } from "./auction-stats";
import { BidHistory } from "./bid-history";
import type { AuctionDetail, MarketViewer } from "./types";
import { BID_HASH, bidPlace } from "./views";

/* The bid dialog loads the first time it opens. */
const BidDialog = dynamic(
	() => import("./bid-dialog").then((m) => m.BidDialog),
	{ ssr: false }
);

/**
 * One auction: the hero with the clock and the leading bid, the numbers
 * around it, every bid so far and the rules. It only draws what it is given;
 * `now` is the page clock (`useNow`), so the state follows the countdown
 * without a reload. `onBid` gets cents that already passed the rule checks,
 * the server checks again.
 */
export function AuctionView({
	auction,
	now,
	viewer,
	pending = false,
	backHref,
	onBid,
	onCancel,
}: {
	auction: AuctionDetail;
	/** Epoch ms; the same value on the server and in the browser at first. */
	now: number;
	viewer: MarketViewer | null;
	pending?: boolean;
	backHref: Route;
	/**
	 * A bid in cents; the buyout price buys the item at once. `onTaken` runs
	 * once the server took the bid.
	 */
	onBid: (amount: number, onTaken?: () => void) => void;
	onCancel: () => void;
}) {
	// Counts openings: each one mounts a fresh dialog at the minimum bid.
	const [opened, setOpened] = useState(0);
	const [bidOpen, setBidOpen] = useState(false);
	const [bidStart, setBidStart] = useState(0);
	const bidMounted = useOpenedOnce(bidOpen);
	const state = shownState(auction, now);
	const phase = auctionPhase(auction, now);
	const ended = phase === "ended";
	const house = isHouse(auction);
	const canBid = ["leading", "outbid", "watching"].includes(state);
	const openBidAt = (start: number) => {
		setBidStart(start);
		setOpened((n) => n + 1);
		setBidOpen(true);
	};
	const openBid = () => openBidAt(0);
	// Back from getting credits: the same bid again (#2057).
	useKeptChoices<{ amount: number }>(
		bidPlace(auction.id),
		viewer !== null && canBid,
		(kept) => openBidAt(kept.amount ?? 0)
	);
	const min = nextMinBid(auction);
	// "Bid again" on My bids and in the notification, while the page has its
	// bid button and the viewer has the credits.
	useHashPress(
		BID_HASH,
		viewer !== null &&
			canBid &&
			(auction.buyout === null || min < auction.buyout) &&
			holdForBid(min, auction.viewer) <= viewer.credits,
		openBid
	);
	// The viewer's money in this auction; nothing for visitors or after the end.
	let side: ReactNode = null;
	if (viewer && canBid) {
		side = <YourBidPanel auction={auction} state={state} viewer={viewer} />;
	} else if (state === "seller" && !house) {
		side = <PayoutPanel auction={auction} />;
	}

	return (
		<PageContainer className="space-y-4">
			<BackLink href={backHref}>Auctions</BackLink>
			<AuctionHero
				auction={auction}
				backHref={backHref}
				now={now}
				onBid={openBid}
				onBuyout={() => {
					if (auction.buyout !== null) {
						onBid(auction.buyout);
					}
				}}
				onCancel={onCancel}
				pending={pending}
				viewer={viewer}
			/>
			{auction.item.type === PET_EGG_ITEM_TYPE ? (
				<div className="rounded-2xl bg-card p-4">
					<EggOddsNote fn={auction.item.effect} type={auction.item.type} />
				</div>
			) : null}
			<AuctionStats auction={auction} upcoming={phase === "upcoming"} />
			<div
				className={cn(
					"grid gap-4 lg:grid-rows-[auto_1fr] lg:items-start",
					side && "lg:grid-cols-[minmax(0,1fr)_22rem]"
				)}
			>
				<BidHistory auction={auction} ended={ended} />
				{/* Beside the history on wide screens, right under it on a phone. */}
				{side ? (
					<div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
						{side}
					</div>
				) : null}
				<div className="lg:col-start-1">
					<RulesPanel house={house} quality={auction.item.quality} />
				</div>
			</div>
			{viewer && canBid && bidMounted ? (
				<BidDialog
					auction={auction}
					credits={viewer.credits}
					key={opened}
					now={now}
					onOpenChange={setBidOpen}
					onSubmit={(amount) => onBid(amount, () => setBidOpen(false))}
					open={bidOpen}
					pending={pending}
					start={bidStart}
				/>
			) : null}
		</PageContainer>
	);
}
