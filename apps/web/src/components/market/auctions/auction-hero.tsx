"use client";

import {
	auctionPhase,
	msLeft,
	msUntilStart,
} from "@hype/contracts/auction-rules";
import { shownCopyName } from "@hype/contracts/shiny";
import type { CSSProperties } from "react";
import { Coin3D } from "@/components/core/coin/coin-3d";
import { Credits } from "@/components/core/num";
import { QualityTag } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { UserChip } from "@/components/market/user-chip";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { PetBrief } from "@/components/pets/pet-brief";
import { formatCredits } from "@/lib/format";
import {
	ITEM_DESCRIPTION_CLASS,
	itemDescriptionText,
} from "@/lib/item-description";
import { qualityColor } from "@/lib/items";

import { AuctionActions, type AuctionHandlers } from "./auction-actions";
import { bidCopy } from "./auction-copy";
import { shownState } from "./auction-list";
import { ClosingStrip, Countdown } from "./countdown";
import { ResultStrip } from "./result-strip";
import { StatePill } from "./state-pill";
import type { Auction, MarketViewer } from "./types";
import "@/auctions.css";
import "@/market.css";

/**
 * Top of the auction page: the item in its quality colour, like the market
 * item page, with the two numbers that decide a bid (time left, current bid),
 * the viewer's state and the buttons. In the last 5 minutes a strip along the
 * foot counts the closing window down; after the end it says what happened.
 */
export function AuctionHero({
	auction,
	now,
	viewer,
	...handlers
}: AuctionHandlers & {
	auction: Auction;
	/** The page clock, epoch ms (see `useNow`). */
	now: number;
	viewer: MarketViewer | null;
}) {
	const { item } = auction;
	const state = shownState(auction, now);
	const phase = auctionPhase(auction, now);
	const left =
		phase === "upcoming" ? msUntilStart(auction, now) : msLeft(auction, now);
	const copy = bidCopy(auction, state, phase);
	return (
		<header
			className="market-hero relative overflow-hidden rounded-2xl bg-card"
			style={{ "--q": qualityColor(item.quality) } as CSSProperties}
		>
			<div className="relative grid gap-x-6 gap-y-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
				<div className="flex min-w-0 items-center gap-4 sm:gap-6">
					<div className="w-24 shrink-0 sm:w-36">
						<ItemTile
							item={item}
							preview={false}
							priority
							size="fill"
							sizes="144px"
							tooltip={false}
							turning
						/>
					</div>
					<div className="min-w-0 space-y-2">
						<QualityTag
							className="font-medium text-foreground text-sm"
							quality={item.quality}
						/>
						<h1 className="text-balance font-display font-extrabold text-[clamp(1.5rem,6.4vw,2.5rem)] uppercase leading-[0.95]">
							<ColouredText text={shownCopyName(item)} />
						</h1>
						{item.description ? (
							<p
								className={`${ITEM_DESCRIPTION_CLASS} max-w-prose text-muted-foreground text-sm`}
							>
								{itemDescriptionText(item.description)}
							</p>
						) : null}
						<PetBrief className="max-w-prose" pet={item.pet} />
						<p className="flex items-center gap-1.5 text-muted-foreground text-sm">
							Auction by
							{auction.seller ? (
								<UserChip className="text-foreground" user={auction.seller} />
							) : (
								<span className="font-medium text-foreground">Titan</span>
							)}
						</p>
					</div>
				</div>
				<div className="flex flex-col gap-3 lg:min-w-80 lg:items-end lg:text-right">
					<StatePill className="self-start lg:self-end" state={state} />
					<div className="flex flex-wrap gap-x-8 gap-y-3 lg:justify-end">
						<Countdown
							endsAt={auction.endsAt}
							left={left}
							phase={phase}
							startsAt={auction.startedAt}
						/>
						<div>
							<p className="text-muted-foreground text-xs">{copy.label}</p>
							<p
								className="auction-bid-in flex items-center gap-2 font-display font-extrabold text-4xl tabular-nums leading-none sm:text-5xl lg:justify-end"
								key={auction.bidCount}
							>
								<Coin3D size={40} />
								<Credits
									bare
									cents={auction.currentBid ?? auction.startPrice}
								/>
							</p>
							<p className="mt-1.5 text-muted-foreground text-xs">
								{copy.note}
							</p>
						</div>
					</div>
					<div className="flex flex-wrap items-center gap-2 lg:justify-end">
						<AuctionActions
							auction={auction}
							state={state}
							viewer={viewer}
							{...handlers}
						/>
					</div>
				</div>
			</div>
			{phase === "closing" ? (
				<ClosingStrip extensions={auction.extensions} left={left} />
			) : null}
			{phase === "ended" ? (
				<ResultStrip auction={auction} state={state} />
			) : null}
			{/* Told once per change, not every second. */}
			<p aria-live="polite" className="sr-only" role="status">
				{phase === "closing"
					? `Final 5 minutes. ${copy.note}.`
					: `${copy.label} ${formatCredits(auction.currentBid ?? auction.startPrice)}. ${copy.note}.`}
			</p>
		</header>
	);
}
