"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ChevronRightIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { ItemImage } from "@/components/market/item-tile";
import type { Listing, MarketItem } from "@/components/market/types";
import { countLabel } from "@/lib/format";

import { timeLeftText } from "./auction-clock";
import { priceOf } from "./auction-list";
import { msLeft } from "./auction-rules";
import { Panel } from "./panel";
import { AddShelves, type ExpanderActions } from "./shelf-parts";
import {
	freeShelves,
	SHELF_RULES,
	type ShelfState,
	shelfLabel,
	shelfState,
} from "./shelves";
import { StallRack, stallIdOf, stallItemOf } from "./stall-rack";
import type { Auction, Stall } from "./types";

const nameOf = (item: MarketItem | null) =>
	item ? `${item.quality} ${plainText(item.name)}` : "Unknown item";

/** Rows shown before "Show all". */
const SHORT = 6;

const NOTE: Record<
	ShelfState,
	(free: number, extra: number, capped: boolean) => string
> = {
	free: (free) => `${free} shelves free. Every listing and auction uses one.`,
	full: (_free, _extra, capped) =>
		capped
			? "All shelves are in use and the stall cannot grow further. Remove a listing to sell another item."
			: "All shelves are in use. Add a shelf or remove a listing to sell another item.",
	last: () => "1 shelf free. Every listing and auction uses one.",
	over: (_free, extra) =>
		`You have ${extra} more ${extra === 1 ? "listing" : "listings"} than shelves. They stay up, but you cannot list another item until some sell or you add shelves.`,
};

/**
 * "My stall", where "My listings" is today: how many shelves are used, what
 * sits on them (fixed-price listings and running auctions) and the way to
 * more shelves. Removing a listing keeps its existing button name.
 */
export function MyStall({
	stall,
	now,
	hrefOf,
	listingHref,
	onRemoveListing,
	...expander
}: Omit<ExpanderActions, "entries" | "expanders"> & {
	stall: Stall;
	now: number;
	hrefOf: (auction: Auction) => Route;
	listingHref: (listing: Listing) => Route;
	onRemoveListing: (listing: Listing) => void;
}) {
	const state = shelfState(stall);
	const blocked = state === "full" || state === "over";
	const [all, setAll] = useState(false);
	const rows = all ? stall.entries : stall.entries.slice(0, SHORT);
	// In the header on wide screens, under the shelves on a phone.
	const addShelves = (
		<AddShelves
			{...expander}
			entries={stall.entries}
			expanders={stall.expanders}
			usage={stall}
			variant={blocked ? "default" : "outline"}
		/>
	);
	return (
		<Panel
			action={<div className="max-sm:hidden">{addShelves}</div>}
			aside={shelfLabel(stall)}
			id="my-stall"
			title="My stall"
		>
			<div className="space-y-3 px-4 pt-4 pb-3">
				<StallRack
					entries={stall.entries}
					total={stall.total}
					used={stall.used}
				/>
				<p
					className={cn(
						"text-xs",
						blocked ? "font-medium text-foreground" : "text-muted-foreground"
					)}
				>
					{NOTE[state](
						freeShelves(stall),
						stall.used - stall.total,
						stall.total >= SHELF_RULES.cap
					)}
				</p>
				<div className="sm:hidden">{addShelves}</div>
			</div>
			{stall.entries.length === 0 ? (
				<p className="px-4 py-6 text-center text-muted-foreground text-sm">
					Nothing on your shelves. Sell an item or start an auction.
				</p>
			) : (
				<ul className="space-y-0.5 px-2 pb-2">
					{rows.map((entry) => (
						<li
							className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-tint"
							key={stallIdOf(entry)}
						>
							<ItemImage
								className="size-9 shrink-0"
								item={stallItemOf(entry)}
							/>
							<div className="min-w-0 flex-1 text-sm">
								<Link
									className="block truncate font-medium hover:underline"
									href={
										(entry.kind === "auction"
											? (hrefOf(entry.auction) as string)
											: (listingHref(entry.listing) as string)) as Route
									}
									prefetch={false}
								>
									{nameOf(stallItemOf(entry))}
								</Link>
								<p className="text-muted-foreground text-xs">
									{entry.kind === "auction"
										? `Auction, ${entry.auction.bidCount === 0 ? "no bids" : countLabel(entry.auction.bidCount, "bid")}, ${timeLeftText(msLeft(entry.auction, now))} left`
										: "Fixed price"}
								</p>
							</div>
							<span className="inline-flex items-center gap-1 font-semibold text-sm tabular-nums">
								<CreditsIcon className="size-3.5" />
								<Credits
									cents={
										entry.kind === "auction"
											? priceOf(entry.auction)
											: entry.listing.price
									}
								/>
							</span>
							{entry.kind === "auction" ? (
								<Button
									aria-label={`Open the auction of ${nameOf(entry.auction.item)}`}
									nativeButton={false}
									render={
										<Link href={hrefOf(entry.auction)} prefetch={false} />
									}
									size="icon-xs"
									variant="ghost"
								>
									<ChevronRightIcon />
								</Button>
							) : (
								<Button
									aria-label="Remove listing"
									disabled={expander.pending}
									onClick={() => onRemoveListing(entry.listing)}
									size="icon-xs"
									title="Remove listing"
									variant="ghost"
								>
									<XIcon />
								</Button>
							)}
						</li>
					))}
				</ul>
			)}
			{stall.entries.length > SHORT ? (
				<div className="p-2">
					<Button
						aria-expanded={all}
						className="w-full"
						onClick={() => setAll((v) => !v)}
						size="sm"
						variant="ghost"
					>
						{all ? "Show fewer" : `Show all ${stall.entries.length}`}
					</Button>
				</div>
			) : null}
		</Panel>
	);
}
