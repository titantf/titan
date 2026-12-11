"use client";

import type { MarketPulse } from "@hype/contracts/market-browse";
import type { SupplyPage } from "@hype/contracts/supply";

import { RelativeTime } from "@/components/site/relative-time";
import { LimitedOffersShelf } from "@/components/supply/limited-offers-shelf";
import { countLabel, formatCredits } from "@/lib/format";

import { TradeTag } from "./market-card";
import { Shelf, ShelfCard } from "./shelf";

const lowestNote = (minPrice: number | null) =>
	minPrice === null
		? "None for sale for credits"
		: `Lowest listing ${formatCredits(minPrice)}`;

/**
 * The shelves above the grid, each only when it has something on it:
 * Limited (the Supply Store's own shelf: it loads, buys and hides itself),
 * Just listed, Most traded today and Wanted (the highest buy orders, so a
 * seller sees where the demand is). The three market shelves read
 * GET /api/market/pulse; without an answer they are left out.
 */
export function MarketShelves({
	pulse,
	initialLimited,
}: {
	pulse: MarketPulse | undefined;
	initialLimited?: SupplyPage;
}) {
	const justListed = pulse?.justListed ?? [];
	const mostTraded = pulse?.mostTraded ?? [];
	const wanted = pulse?.wanted ?? [];
	return (
		<div className="space-y-6 empty:hidden">
			<LimitedOffersShelf callbackURL="/market" initial={initialLimited} />
			{justListed.length > 0 ? (
				<Shelf
					hint="The newest listings, whatever they sell for."
					id="shelf-just-listed"
					title="Just listed"
				>
					{justListed.map((listing) => (
						<ShelfCard
							credits={listing.price !== null}
							item={listing.item}
							key={listing.id}
							note={<RelativeTime date={listing.createdAt} prefix="Listed" />}
							tag={listing.forItems ? <TradeTag /> : null}
							value={
								listing.price === null
									? "For items"
									: formatCredits(listing.price)
							}
						/>
					))}
				</Shelf>
			) : null}
			{mostTraded.length > 0 ? (
				<Shelf
					hint="Most sales in the last 24 hours, with the median price paid."
					id="shelf-most-traded"
					title="Most traded today"
				>
					{mostTraded.map((entry) => (
						<ShelfCard
							item={entry.item}
							key={entry.item.id}
							note={`Median ${formatCredits(entry.median24h)}`}
							value={countLabel(entry.volume24h, "sale")}
						/>
					))}
				</Shelf>
			) : null}
			{wanted.length > 0 ? (
				<Shelf
					hint="Players are waiting to buy these. Open an item to sell yours at once."
					id="shelf-wanted"
					title="Wanted"
				>
					{wanted.map((entry) => (
						<ShelfCard
							credits
							item={entry.item}
							key={entry.item.id}
							note={`${countLabel(entry.wanted, "wanted", "wanted")}. ${lowestNote(entry.minPrice)}`}
							value={`Pays ${formatCredits(entry.topOrder)}`}
						/>
					))}
				</Shelf>
			) : null}
		</div>
	);
}
