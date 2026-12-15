"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";
import type { ReactNode } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits, Num } from "@/components/core/num";
import {
	ItemImage,
	ItemTooltip,
	UserChip,
} from "@/components/market/item-tile";
import type { Listing, ListingWant } from "@/components/market/types";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { formatCredits } from "@/lib/format";

import { BlockBody } from "./block-state";
import { Panel } from "./panel";
import type { Block, MarketViewer } from "./types";

/** One wanted item as a small tile in its quality frame, with the quantity. */
export function WantTile({
	want,
	signedIn,
}: {
	want: ListingWant;
	signedIn: boolean;
}) {
	const enough = want.have >= want.quantity;
	return (
		<li className="flex w-16 flex-col items-center gap-1 text-center">
			<ItemTooltip item={want.item}>
				<div className="relative">
					<ItemImage className="size-12" item={want.item} />
					{want.quantity > 1 ? (
						<span className="absolute -right-1 -bottom-1 rounded-md bg-foreground px-1 font-semibold text-[11px] text-background tabular-nums">
							×<Num value={want.quantity} />
						</span>
					) : null}
				</div>
			</ItemTooltip>
			<span className="sr-only">
				<Num value={want.quantity} /> × {want.item.quality}{" "}
				<ColouredText text={want.item.name} />
			</span>
			{signedIn ? (
				<span
					className={cn(
						"text-[11px] leading-tight",
						enough ? "font-medium text-success" : "text-muted-foreground"
					)}
				>
					You have <Num value={Math.min(want.have, want.quantity)} /> of{" "}
					<Num value={want.quantity} />
				</span>
			) : null}
		</li>
	);
}

/**
 * Listings of the item that ask for items instead of credits. Each row shows
 * what the seller wants as tiles, the credits on top if any, and "Trade for
 * it". A listing is instant and fixed: whoever has everything asked for gets
 * the item at once (a trade post, by contrast, is open to offers).
 */
export function ForTradeList({
	listings,
	viewer,
	pending,
	onTrade,
	footer,
}: {
	listings: Block<Listing[]>;
	viewer: MarketViewer | null;
	pending: boolean;
	onTrade: (listing: Listing) => void;
	footer?: ReactNode;
}) {
	const count = listings.data?.length ?? 0;
	// Nothing asks for items: the block would only be an empty frame.
	if (listings.data && count === 0) {
		return null;
	}
	return (
		<Panel
			aside={count > 0 ? `${count} listed, instant, fixed price` : undefined}
			id="for-trade"
			title="For items"
		>
			<BlockBody block={listings} what="the listings that ask for items">
				{(rows) => (
					<ul className="space-y-1 px-2">
						{rows.map((listing) => {
							const own = viewer?.userId === listing.seller.userId;
							return (
								<li
									className="space-y-2 rounded-xl px-2 py-2 transition-colors hover:bg-muted"
									key={listing.id}
								>
									<div className="flex items-center justify-between gap-2 text-sm">
										<UserChip className="min-w-0" user={listing.seller} />
										<span className="shrink-0 text-muted-foreground text-xs">
											{own ? "Your listing" : "wants"}
										</span>
									</div>
									<ul
										aria-label="Wanted items"
										className="flex flex-wrap gap-2"
									>
										{listing.wants.map((want) => (
											<WantTile
												key={want.item.id}
												signedIn={Boolean(viewer) && !own}
												want={want}
											/>
										))}
									</ul>
									<div className="flex flex-wrap items-center justify-between gap-2">
										<span className="inline-flex items-center gap-1 text-muted-foreground text-xs">
											{listing.price > 0 ? (
												<>
													Plus
													<CreditsIcon className="size-3" />
													<Credits cents={listing.price} /> on top
												</>
											) : (
												"No credits on top"
											)}
										</span>
										{viewer ? (
											<Button
												disabled={own || pending || !listing.viewerCanFulfil}
												onClick={() => onTrade(listing)}
												size="sm"
											>
												Trade for it
											</Button>
										) : (
											<Link
												className={buttonVariants({ size: "sm" })}
												href="/login"
											>
												Sign in to trade
											</Link>
										)}
									</div>
									{viewer && !own && !listing.viewerCanFulfil ? (
										<p className="text-muted-foreground text-xs">
											{viewer.credits < listing.price
												? `You need ${formatCredits(listing.price - viewer.credits)} more credits.`
												: "You do not have everything this seller asks for."}
										</p>
									) : null}
								</li>
							);
						})}
					</ul>
				)}
			</BlockBody>
			{footer ? <div className="px-2 pt-2 empty:hidden">{footer}</div> : null}
		</Panel>
	);
}
