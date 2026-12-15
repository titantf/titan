"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode, Ref } from "react";
import { Credits } from "@/components/core/num";
import { HistoryBriefLine } from "@/components/items/history/history-link";
import { UserChip } from "@/components/market/item-tile";
import type { Listing, MarketItem } from "@/components/market/types";
import { RelativeTime } from "@/components/site/relative-time";

import { BlockBody } from "./block-state";
import { BuyButton } from "./buy-button";
import { Panel } from "./panel";
import type { Block, MarketViewer } from "./types";

/**
 * Every listing of the item, cheapest first, each with its own Buy button.
 * While the first page loads it shows skeleton rows; a failed read shows its
 * own error with Retry. `wide` lays the rows out in columns (the page without
 * a chart).
 */
export function ForSaleList({
	item,
	listings,
	count,
	viewer,
	pending,
	onBuy,
	footer,
	listRef,
	wide = false,
}: {
	item: MarketItem;
	listings: Block<Listing[]>;
	/** "12" or "12+" while more pages can load; null until they are known. */
	count: string | null;
	viewer: MarketViewer | null;
	pending: boolean;
	onBuy: (listing: Listing) => void;
	/** "Load more", under the rows. */
	footer?: ReactNode;
	/** Focus lands here when the bought listing leaves the list. */
	listRef?: Ref<HTMLUListElement>;
	wide?: boolean;
}) {
	const rows = listings.data ?? [];
	const cheapest = rows.find((l) => l.seller.userId !== viewer?.userId);
	const short =
		viewer && cheapest && viewer.credits < cheapest.price
			? cheapest.price - viewer.credits
			: 0;
	return (
		<Panel
			aside={count === null ? undefined : `${count} listed`}
			id="for-sale"
			title="For sale"
		>
			<BlockBody block={listings} what="the listings">
				{(data) => (
					<ForSaleRows
						item={item}
						listings={data}
						listRef={listRef}
						onBuy={onBuy}
						pending={pending}
						viewer={viewer}
						wide={wide}
					/>
				)}
			</BlockBody>
			{short > 0 ? (
				<p className="mx-2 mt-1 rounded-xl bg-muted px-3 py-2 text-muted-foreground text-xs">
					You need <Credits cents={short} /> more for the cheapest one.
				</p>
			) : null}
			{footer ? <div className="px-2 pt-2 empty:hidden">{footer}</div> : null}
		</Panel>
	);
}

/** The rows of a loaded first page, or the empty state. */
function ForSaleRows({
	item,
	listings,
	viewer,
	pending,
	onBuy,
	listRef,
	wide,
}: {
	item: MarketItem;
	listings: Listing[];
	viewer: MarketViewer | null;
	pending: boolean;
	onBuy: (listing: Listing) => void;
	listRef?: Ref<HTMLUListElement>;
	wide: boolean;
}) {
	return listings.length === 0 ? (
		<p className="px-4 py-8 text-center text-muted-foreground text-sm">
			Nobody is selling this item right now.
		</p>
	) : (
		<ul
			aria-label="Listings"
			className={cn(
				// Rows are inset by their own padding, so the names line up
				// with the heading above.
				"px-2 outline-none",
				wide && "grid gap-x-2 sm:grid-cols-2 lg:grid-cols-3"
			)}
			ref={listRef}
			tabIndex={-1}
		>
			{listings.map((listing) => (
				<li
					className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-muted"
					key={listing.id}
				>
					<div className="min-w-0 flex-1 space-y-0.5 text-sm">
						<UserChip className="max-w-full" user={listing.seller} />
						<p className="text-muted-foreground text-xs">
							{viewer?.userId === listing.seller.userId ? (
								"Your listing"
							) : (
								<RelativeTime date={listing.createdAt} prefix="Listed" />
							)}
						</p>
						<HistoryBriefLine
							brief={listing.history}
							className="text-xs"
							serial={listing.serial}
						/>
					</div>
					<BuyButton
						item={item}
						listing={listing}
						onBuy={onBuy}
						pending={pending}
						viewer={viewer}
					/>
				</li>
			))}
		</ul>
	);
}
