"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button, buttonVariants } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";

import { ConfirmButton } from "@/components/core/confirm-button";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { formatCredits } from "@/lib/format";

import { holdForBid, nextMinBid, type ViewerState } from "./auction-rules";
import type { Auction, MarketViewer } from "./types";

const BID_LABEL: Partial<Record<ViewerState, string>> = {
	leading: "Raise your bid",
	outbid: "Bid again",
	watching: "Place bid",
};

export interface AuctionHandlers {
	/** Where "Back to auctions" goes. */
	backHref: Route;
	/** Opens the bid dialog. */
	onBid: () => void;
	/** Buys at the buyout price (already confirmed). */
	onBuyout: () => void;
	/** Cancels the viewer's own auction (already confirmed). */
	onCancel: () => void;
	pending: boolean;
}

/**
 * The buttons of the auction page for the viewer's state. Signed out: a link
 * to the login page. Own auction: cancel, while nobody has bid. Bidders: bid
 * and, with a buyout price, buy now. After the end: where to go next.
 */
export function AuctionActions({
	auction,
	state,
	viewer,
	backHref,
	onBid,
	onBuyout,
	onCancel,
	pending,
}: AuctionHandlers & {
	auction: Auction;
	state: ViewerState;
	viewer: MarketViewer | null;
}) {
	const min = nextMinBid(auction);
	const name = `${auction.item.quality} ${plainText(auction.item.name)}`;
	const bidLabel = BID_LABEL[state];

	if (state === "guest") {
		return (
			<Link className={buttonVariants()} href="/login">
				<span className="inline-flex items-center">
					Login to bid (from
					<CreditsIcon className="mr-0.5 ml-1 size-4 scale-100" />
					<Credits cents={min} />)
				</span>
			</Link>
		);
	}
	if (state === "seller") {
		return auction.bidCount === 0 ? (
			<ConfirmButton
				confirmLabel="Cancel auction"
				description="The item goes back to your inventory and its shelf is free again. No fee."
				destructive
				disabled={pending}
				onConfirm={onCancel}
				size="default"
				title={`Cancel the auction of ${name}?`}
			>
				Cancel auction
			</ConfirmButton>
		) : (
			<p className="max-w-64 text-muted-foreground text-xs">
				You cannot bid on your own auction, and an auction with bids cannot be
				cancelled.
			</p>
		);
	}
	if (!(viewer && bidLabel)) {
		return (
			<>
				{state === "won" ? (
					<Link className={buttonVariants()} href="/inventory">
						Open inventory
					</Link>
				) : null}
				<Link
					className={buttonVariants({ variant: "outline" })}
					href={backHref}
				>
					Back to auctions
				</Link>
			</>
		);
	}
	return (
		<BidderActions
			auction={auction}
			bidLabel={bidLabel}
			leading={state === "leading"}
			onBid={onBid}
			onBuyout={onBuyout}
			pending={pending}
			viewer={viewer}
		/>
	);
}

/** Bid and, with a buyout price, buy now. Short of credits: why not. */
function BidderActions({
	auction,
	bidLabel,
	leading,
	viewer,
	onBid,
	onBuyout,
	pending,
}: Pick<AuctionHandlers, "onBid" | "onBuyout" | "pending"> & {
	auction: Auction;
	bidLabel: string;
	leading: boolean;
	viewer: MarketViewer;
}) {
	const min = nextMinBid(auction);
	const name = `${auction.item.quality} ${plainText(auction.item.name)}`;
	const short = holdForBid(min, auction.viewer) - viewer.credits;
	const { buyout } = auction;
	const buyoutCost = buyout === null ? 0 : holdForBid(buyout, auction.viewer);
	// Once the next bid would reach the buyout, buying is the only bid left.
	const onlyBuyout = buyout !== null && min >= buyout;
	return (
		<>
			{onlyBuyout ? null : (
				<Button
					className="max-sm:flex-1"
					disabled={short > 0 || pending}
					onClick={onBid}
					variant={leading ? "outline" : "default"}
				>
					<span className="inline-flex items-center">
						{bidLabel} (from
						<CreditsIcon className="mr-0.5 ml-1 size-4 scale-100" />
						<Credits cents={min} />)
					</span>
				</Button>
			)}
			{buyout === null ? null : (
				<ConfirmButton
					className="max-sm:flex-1"
					confirmLabel="Buy now"
					description={
						leading
							? `${formatCredits(buyoutCost, { unit: true })} more will be taken from your balance, on top of your held bid. The auction ends and the item is yours.`
							: `${formatCredits(buyoutCost, { unit: true })} will be taken from your balance. The auction ends and the item is yours.`
					}
					disabled={buyoutCost > viewer.credits || pending}
					onConfirm={onBuyout}
					size="default"
					title={`Buy ${name} now for ${formatCredits(buyout)}?`}
					variant={onlyBuyout ? "default" : "outline"}
				>
					<span className="inline-flex items-center">
						Buy now (
						<CreditsIcon className="mx-0.5 size-4 scale-100" />
						<Credits cents={buyout} />)
					</span>
				</ConfirmButton>
			)}
			{short > 0 ? (
				<p className="basis-full text-muted-foreground text-xs">
					You have <Credits cents={viewer.credits} />. You need{" "}
					<Credits cents={short} /> more for the next bid.
				</p>
			) : null}
			{short <= 0 && buyoutCost > viewer.credits ? (
				<p className="basis-full text-muted-foreground text-xs">
					Buying now takes <Credits cents={buyoutCost} />. You have{" "}
					<Credits cents={viewer.credits} />.
				</p>
			) : null}
		</>
	);
}
