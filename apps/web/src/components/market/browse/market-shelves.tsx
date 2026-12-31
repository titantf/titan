"use client";

import type { MarketPulse } from "@hype/contracts/market-browse";
import { compactNumber } from "@hype/contracts/number-format";
import type { SupplyPage } from "@hype/contracts/supply";
import { CurrencyText } from "@/components/core/currency-amount";
import { Credits } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { LimitedOffersShelf } from "@/components/supply/limited-offers-shelf";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { formatCredits } from "@/lib/format";

import { TradeTag } from "./market-card";
import { Shelf, ShelfCard } from "./shelf";

const lowestNote = (minPrice: number | null, t: Translate) =>
	minPrice === null
		? t("None for sale for credits")
		: t("Lowest listing {price}", {
				price: formatCredits(minPrice, { unit: true }),
			});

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
	const t = useT();
	const justListed = pulse?.justListed ?? [];
	const mostTraded = pulse?.mostTraded ?? [];
	const wanted = pulse?.wanted ?? [];
	return (
		<div className="space-y-6 empty:hidden">
			<LimitedOffersShelf callbackURL="/market" initial={initialLimited} />
			{justListed.length > 0 ? (
				<Shelf
					hint={t("The newest listings, whatever they sell for.")}
					id="shelf-just-listed"
					title={t("Just listed")}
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
									? t("For items")
									: formatCredits(listing.price)
							}
						/>
					))}
				</Shelf>
			) : null}
			{mostTraded.length > 0 ? (
				<Shelf
					hint={t(
						"Most sales in the last 24 hours, with the median price paid."
					)}
					id="shelf-most-traded"
					title={t("Most traded today")}
				>
					{mostTraded.map((entry) => (
						<ShelfCard
							item={entry.item}
							key={entry.item.id}
							note={
								<>
									Median <Credits cents={entry.median24h} />
								</>
							}
							value={
								entry.volume24h === 1
									? t("1 sale")
									: t("{count} sales", {
											count: compactNumber(entry.volume24h),
										})
							}
						/>
					))}
				</Shelf>
			) : null}
			{wanted.length > 0 ? (
				<Shelf
					hint={t(
						"Players are waiting to buy these. Open an item to sell yours at once."
					)}
					id="shelf-wanted"
					title={t("Wanted")}
				>
					{wanted.map((entry) => (
						<ShelfCard
							credits
							item={entry.item}
							key={entry.item.id}
							note={
								<CurrencyText>
									{`${t("{count} wanted", { count: compactNumber(entry.wanted) })}. ${lowestNote(entry.minPrice, t)}`}
								</CurrencyText>
							}
							value={formatCredits(entry.topOrder)}
						/>
					))}
				</Shelf>
			) : null}
		</div>
	);
}
