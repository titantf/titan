import {
	auctionPhase,
	closingShare,
	msLeft,
	msUntilStart,
	viewerState,
} from "@hype/contracts/auction-rules";
import { plainText } from "@hype/contracts/colour-codes";
import { shinyName, shownCopyName } from "@hype/contracts/shiny";
import { cn } from "@hype/ui/lib/utils";
import { ClockIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { Credits } from "@/components/core/num";
import { QualityTag } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { countLabel } from "@/lib/format";

import { startsInWords, timeLeftText, timeLeftWords } from "./auction-clock";
import { isHouse, priceOf } from "./auction-list";
import { StatePill } from "./state-pill";
import type { Auction } from "./types";
import "@/auctions.css";

/**
 * One auction in the browse grid: the item, the leading bid, the bids so far
 * and the time left. In the last 5 minutes the time turns to the warning
 * colour and the closing bar runs along the foot of the card. A Titan auction
 * says so, and until it starts the time is the one to its start.
 */
export function AuctionCard({
	auction,
	now,
	href,
	priority = false,
}: {
	auction: Auction;
	now: number;
	href: Route;
	/** First row: load the art eagerly. */
	priority?: boolean;
}) {
	const { item } = auction;
	const left = msLeft(auction, now);
	const phase = auctionPhase(auction, now);
	const closing = phase === "closing";
	const upcoming = phase === "upcoming";
	const wait = msUntilStart(auction, now);
	return (
		<Link
			className={cn(
				"group relative flex flex-col gap-2 overflow-hidden rounded-xl bg-card p-2.5 transition-colors hover:bg-muted/50",
				closing && "bg-warning/10 hover:bg-warning/15"
			)}
			href={href}
			prefetch={false}
		>
			<div className="relative">
				<ItemTile
					beside="name and quality"
					item={item}
					priority={priority}
					size="fill"
					sizes="(min-width: 1024px) 15rem, (min-width: 640px) 30vw, 46vw"
					tooltip={false}
				/>
				<span className="absolute top-1 left-1 rounded-full bg-card empty:hidden">
					<StatePill quiet size="sm" state={viewerState(auction, now)} />
				</span>
			</div>
			<div className="min-w-0 space-y-0.5">
				<p
					className="truncate font-medium text-sm"
					title={shinyName(item.shiny, plainText(item.name))}
				>
					<ColouredText text={shownCopyName(item)} />
				</p>
				<QualityTag quality={item.quality} />
			</div>
			<div className="mt-auto flex items-end justify-between gap-2">
				<div>
					<p className="text-muted-foreground text-xs">
						{auction.currentBid === null ? "Starts at" : "Current bid"}
					</p>
					<p className="flex items-center gap-1 font-display font-extrabold text-xl tabular-nums leading-none">
						<Credits cents={priceOf(auction)} />
					</p>
				</div>
				<p className="text-muted-foreground text-xs">
					{auction.bidCount === 0
						? "No bids"
						: countLabel(auction.bidCount, "bid")}
				</p>
			</div>
			<div className="flex items-center justify-between gap-2 pt-1 text-xs">
				<span
					className={cn(
						"inline-flex items-center gap-1 tabular-nums",
						closing ? "font-semibold text-warning" : "text-foreground"
					)}
				>
					<ClockIcon aria-hidden="true" className="size-3.5" />
					<span aria-hidden="true">
						{upcoming ? `Starts in ${timeLeftText(wait)}` : timeLeftText(left)}
					</span>
					<span className="sr-only">
						{upcoming ? startsInWords(wait) : timeLeftWords(left)}
					</span>
				</span>
				{isHouse(auction) ? (
					<span className="truncate text-muted-foreground">By Titan</span>
				) : null}
				{auction.buyout === null ? null : (
					<span className="inline-flex min-w-0 items-center gap-1 text-muted-foreground">
						Buyout
						<Credits cents={auction.buyout} />
					</span>
				)}
			</div>
			{closing ? (
				<span
					aria-hidden="true"
					className="auction-fuse absolute inset-x-0 bottom-0 h-0.5 bg-warning"
					style={{ "--share": closingShare(left) } as CSSProperties}
				/>
			) : null}
		</Link>
	);
}
