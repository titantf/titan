"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { unusualName } from "@hype/contracts/unusual-effects";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";

import { RelativeTime } from "@/components/site/relative-time";
import { PlayerCell } from "@/components/stats/player-cell";
import { formatCredits } from "@/lib/format";

import { comparePrice, stackLabel, wantedProgress } from "./browse/price-words";
import {
	blockedReason,
	DealAction,
	type ListingHandler,
	type ListingRowData,
	type ListingViewer,
	OwnActions,
	priceOnTop,
	RowAttributes,
	RowItem,
	RowPrice,
	RowWants,
} from "./listing-row-parts";

export type { ListingRowData, ListingViewer } from "./listing-row-parts";

/** The seller as the site shows players; "Your listing" on the viewer's own. */
function Seller({
	seller,
	own,
}: {
	seller: ListingRowData["seller"];
	own: boolean;
}) {
	if (own) {
		return (
			<span className="rounded-full bg-brand/15 px-2 py-0.5 font-medium text-brand-text text-xs">
				Your listing
			</span>
		);
	}
	// A seller whose profile is gone has no page to link to.
	if (!seller.steamId) {
		return <span className="text-muted-foreground">{seller.name}</span>;
	}
	return <PlayerCell player={seller} />;
}

/** Who sells it and since when it is listed. */
function RowSeller({
	listing,
	own,
	hideSeller,
}: {
	listing: ListingRowData;
	own: boolean;
	hideSeller: boolean;
}) {
	return (
		<div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
			{hideSeller ? null : <Seller own={own} seller={listing.seller} />}
			<RelativeTime
				className="text-muted-foreground text-xs"
				date={listing.createdAt}
				prefix="Listed"
				withTitle
			/>
		</div>
	);
}

/**
 * One listing: what makes this copy different (stack size, copy number, an
 * Unusual effect), who sells it, how long it has been listed, the price against the lowest
 * listing, and for a listing that asks for items the wanted tiles with how
 * many of them the viewer owns. One action per row: Buy now, Trade for it,
 * or on the viewer's own listing Change price and Remove.
 *
 * The row moves nothing itself: `onBuy`, `onTrade`, `onChangePrice` and
 * `onRemove` are the caller's actions (the market routes). An action whose
 * handler is missing is not drawn.
 */
export function ListingRow({
	listing,
	lowest = null,
	viewer,
	pending = false,
	showItem = false,
	hideSeller = false,
	signInTo,
	onBuy,
	onTrade,
	onChangePrice,
	onRemove,
	className,
}: {
	listing: ListingRowData;
	/** Lowest active credit listing of the item, in cents; null: unknown. */
	lowest?: number | null;
	viewer: ListingViewer | null;
	/** An action of this list is running: the buttons wait. */
	pending?: boolean;
	/** Start the row with the item (lists of different items, "My listings"). */
	showItem?: boolean;
	/** Leave the seller out (a list of the viewer's own listings). */
	hideSeller?: boolean;
	/** Where signing in returns to. Default: the item's page. */
	signInTo?: string;
	onBuy?: ListingHandler;
	onTrade?: ListingHandler;
	onChangePrice?: ListingHandler;
	onRemove?: ListingHandler;
	className?: string;
}) {
	const { item } = listing;
	const wants = listing.wants ?? [];
	const forItems = listing.forItems ?? wants.length > 0;
	const own = viewer?.userId === listing.seller.userId;
	// What the viewer brings to another player's listing.
	const buyer = own ? null : viewer;
	const reason = buyer ? blockedReason(listing, buyer, forItems) : null;
	const href = (item ? `/market/${item.id}` : "/market") as Route;
	const label = item
		? unusualName(item.unusual, `${item.quality} ${plainText(item.name)}`)
		: "this item";
	return (
		<li
			className={cn(
				"flex flex-col gap-x-3 gap-y-2 rounded-xl px-2 py-2.5 transition-colors hover:bg-tint sm:flex-row sm:items-center",
				className
			)}
		>
			{showItem ? <RowItem href={href} item={item} /> : null}
			<div className="min-w-0 flex-1 space-y-1.5">
				<RowSeller hideSeller={hideSeller} listing={listing} own={own} />
				<RowAttributes
					serial={listing.attributes?.serial}
					stack={stackLabel(listing.attributes?.quantity)}
					unusual={item?.unusual}
				/>
				<RowWants
					progress={buyer ? wantedProgress(wants) : null}
					wants={wants}
				/>
				{reason ? (
					<p className="text-muted-foreground text-xs">{reason}</p>
				) : null}
			</div>
			<div className="flex items-center justify-between gap-3 sm:justify-end">
				<RowPrice
					compare={forItems ? null : comparePrice(listing.price, lowest)}
					price={
						forItems ? priceOnTop(listing.price) : formatCredits(listing.price)
					}
				/>
				<div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
					{own ? (
						<OwnActions
							forItems={forItems}
							label={label}
							listing={listing}
							onChangePrice={onChangePrice}
							onRemove={onRemove}
							pending={pending}
						/>
					) : (
						<DealAction
							blocked={reason !== null}
							forItems={forItems}
							label={label}
							listing={listing}
							onBuy={onBuy}
							onTrade={onTrade}
							pending={pending}
							signedIn={viewer !== null}
							signInTo={signInTo ?? href}
						/>
					)}
				</div>
			</div>
		</li>
	);
}
