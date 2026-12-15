"use client";

import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";

import { BlockBody } from "./block-state";
import { Panel } from "./panel";
import { percentChange } from "./price-history";
import { TrendChip } from "./trend-chip";
import type { Block, SaleRecord } from "./types";

/** The price of a sale paid in credits, and how it sits against the median. */
function PricedCells({
	sale,
	median,
}: {
	sale: SaleRecord;
	median: number | null;
}) {
	return (
		<>
			<td className="px-4 py-2 font-semibold tabular-nums">
				<span className="inline-flex items-center gap-1">
					<CreditsIcon className="size-3.5 scale-100" />
					<Credits cents={sale.price} />
				</span>
				{sale.viaBuyOrder ? (
					<span className="block font-normal text-muted-foreground text-xs">
						Buy order
					</span>
				) : null}
			</td>
			<td className="px-4 py-2">
				{sale.counted ? (
					<TrendChip
						className="font-medium text-xs"
						pct={median === null ? null : percentChange(median, sale.price)}
					/>
				) : (
					<span className="text-muted-foreground text-xs">
						Not counted in prices
					</span>
				)}
			</td>
		</>
	);
}

/** One sale: its price (or that it went for items) and when. */
function SaleRow({
	sale,
	median,
}: {
	sale: SaleRecord;
	median: number | null;
}) {
	return (
		<tr className="even:bg-muted/60">
			{sale.forItems ? (
				<td className="px-4 py-2 font-medium" colSpan={2}>
					Traded for items
					<span className="block font-normal text-muted-foreground text-xs">
						Not counted in prices
					</span>
				</td>
			) : (
				<PricedCells median={median} sale={sale} />
			)}
			<td className="px-4 py-2 text-right text-muted-foreground">
				<RelativeTime
					date={sale.soldAt}
					prefix={sale.approximate ? "about" : undefined}
					withTitle
				/>
			</td>
		</tr>
	);
}

/**
 * The newest sales of the item: what was paid and when. Buyer and seller are
 * not shown. `median` (the 24-hour median) puts each price in context. A
 * listing that was traded for items has no price and says so.
 */
export function RecentSales({
	sales,
	median,
}: {
	sales: Block<{ items: SaleRecord[] }>;
	median: number | null;
}) {
	const count = sales.data?.items.length ?? 0;
	return (
		<Panel
			aside={count > 0 ? `Last ${count}` : undefined}
			id="recent-sales"
			title="Recent sales"
		>
			<BlockBody block={sales} rows={5} what="the recent sales">
				{({ items }) =>
					items.length === 0 ? (
						<p className="px-4 py-8 text-center text-muted-foreground text-sm">
							No sales yet. The first sale starts the chart.
						</p>
					) : (
						<table className="w-full text-sm">
							<thead className="text-left text-muted-foreground text-xs">
								<tr>
									<th className="px-4 py-2 font-medium" scope="col">
										Price
									</th>
									<th className="px-4 py-2 font-medium" scope="col">
										Against median
									</th>
									<th className="px-4 py-2 text-right font-medium" scope="col">
										Sold
									</th>
								</tr>
							</thead>
							<tbody>
								{items.map((sale) => (
									<SaleRow key={sale.id} median={median} sale={sale} />
								))}
							</tbody>
						</table>
					)
				}
			</BlockBody>
		</Panel>
	);
}
