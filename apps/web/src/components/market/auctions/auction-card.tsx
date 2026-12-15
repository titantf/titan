import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import { ClockIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { QualityTag } from "@/components/items/item-image";
import { ItemImage } from "@/components/market/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { countLabel } from "@/lib/format";

import { timeLeftText, timeLeftWords } from "./auction-clock";
import { priceOf } from "./auction-list";
import {
	auctionPhase,
	closingShare,
	msLeft,
	viewerState,
} from "./auction-rules";
import { StatePill } from "./state-pill";
import type { Auction } from "./types";

/**
 * One auction in the browse grid: the item, the leading bid, the bids so far
 * and the time left. In the last 5 minutes the time turns to the warning
 * colour and the closing bar runs along the foot of the card.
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
	const closing = auctionPhase(auction, now) === "closing";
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
				<ItemImage item={item} priority={priority} />
				<span className="absolute top-1 left-1 rounded-full bg-card empty:hidden">
					<StatePill quiet size="sm" state={viewerState(auction, now)} />
				</span>
			</div>
			<div className="min-w-0 space-y-0.5">
				<p
					className="truncate font-medium text-sm"
					title={plainText(item.name)}
				>
					<ColouredText text={item.name} />
				</p>
				<QualityTag quality={item.quality} />
			</div>
			<div className="mt-auto flex items-end justify-between gap-2">
				<div>
					<p className="text-muted-foreground text-xs">
						{auction.currentBid === null ? "Starts at" : "Current bid"}
					</p>
					<p className="flex items-center gap-1 font-display font-extrabold text-xl tabular-nums leading-none">
						<CreditsIcon className="size-5" />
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
					<span aria-hidden="true">{timeLeftText(left)}</span>
					<span className="sr-only">{timeLeftWords(left)}</span>
				</span>
				{auction.buyout === null ? null : (
					<span className="inline-flex min-w-0 items-center gap-1 text-muted-foreground">
						Buyout
						<CreditsIcon className="size-3 scale-100" />
						<span className="truncate">
							<Credits cents={auction.buyout} />
						</span>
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
