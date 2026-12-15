import type { ReactNode } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits as CreditsAmount } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel, formatCredits, formatNumber } from "@/lib/format";

import { percentChange } from "./price-history";
import { TrendChip } from "./trend-chip";
import type { Auction } from "./types";

/** One cell, drawn like the stats of the market item page. */
function Stat({
	label,
	value,
	note,
}: {
	label: string;
	value: ReactNode;
	note?: ReactNode;
}) {
	return (
		<div className="rounded-xl bg-card px-4 py-3">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="mt-0.5 font-semibold text-lg tabular-nums leading-tight">
				{value}
			</dd>
			{note ? <dd className="text-muted-foreground text-xs">{note}</dd> : null}
		</div>
	);
}

/** A credit amount in a stat cell, with the coin before it. */
function Credits({ cents }: { cents: number }) {
	return (
		<span className="inline-flex items-center gap-1">
			<CreditsIcon className="size-4.5" />
			<CreditsAmount cents={cents} />
		</span>
	);
}

/**
 * The four numbers under the hero: where the price started, how busy the
 * bidding is, how the bid compares with what the item sells for on the
 * market, and the buyout price.
 */
export function AuctionStats({ auction }: { auction: Auction }) {
	const median = auction.marketMedian ?? null;
	const price = auction.currentBid ?? auction.startPrice;
	return (
		<dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
			<Stat
				label="Starting price"
				note={<RelativeTime date={auction.startedAt} prefix="Started" />}
				value={<Credits cents={auction.startPrice} />}
			/>
			<Stat
				label="Bids"
				note={
					auction.bidCount > 0
						? countLabel(auction.bidderCount, "bidder")
						: "Be the first"
				}
				value={formatNumber(auction.bidCount)}
			/>
			<Stat
				label="Against market median"
				note={
					median === null
						? "No sales in 24 hours"
						: `Median ${formatCredits(median)}, 24 hours`
				}
				value={
					<TrendChip
						pct={median === null ? null : percentChange(median, price)}
					/>
				}
			/>
			<Stat
				label="Buyout"
				note={
					auction.buyout === null
						? "The highest bid wins"
						: "Ends the auction at once"
				}
				value={
					auction.buyout === null ? "None" : <Credits cents={auction.buyout} />
				}
			/>
		</dl>
	);
}
