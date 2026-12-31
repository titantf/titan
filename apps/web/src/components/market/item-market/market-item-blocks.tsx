"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import { useT } from "@/i18n/provider";

import { BlockError } from "./block-state";
import { MarketStats } from "./market-stats";
import type { PriceRange } from "./price-history";
import { PriceHistoryCard } from "./price-history-card";
import type { Block, MarketSummary, PriceHistory } from "./types";

/** The market numbers of one item: the stats, an error with a retry, or a skeleton. */
export function MarketStatsBlock({
	summary,
}: {
	summary: Block<MarketSummary>;
}) {
	const t = useT();
	if (summary.data) {
		return <MarketStats summary={summary.data} />;
	}
	if (summary.error) {
		return (
			<BlockError
				className="rounded-2xl bg-card"
				error={summary.error}
				onRetry={summary.retry}
				title={t("Couldn't load the market numbers")}
			/>
		);
	}
	return (
		<div aria-busy="true" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
			{["a", "b", "c", "d"].map((key) => (
				<Skeleton className="h-[4.5rem] rounded-2xl" key={key} />
			))}
		</div>
	);
}

/** The price history block's state: the data plus the range picker. */
export type PriceHistoryState = Block<PriceHistory> & {
	loading: boolean;
	range: PriceRange;
	setRange: (range: PriceRange) => void;
};

/** The price history of one item: the chart, an error with a retry, or a skeleton. */
export function PriceHistoryBlock({
	history,
	neverSold,
}: {
	history: PriceHistoryState;
	/** The item has no recorded sale at all (the chart says so). */
	neverSold: boolean;
}) {
	const t = useT();
	if (history.data) {
		return (
			<PriceHistoryCard
				loading={history.loading}
				neverSold={neverSold}
				onRangeChange={history.setRange}
				points={history.data.points}
				range={history.range}
			/>
		);
	}
	return (
		<section className="rounded-2xl bg-card py-4">
			{history.error ? (
				<BlockError
					error={history.error}
					onRetry={history.retry}
					title={t("Couldn't load the price history")}
				/>
			) : (
				<div aria-busy="true" className="px-4">
					<Skeleton className="h-72 rounded-xl" />
				</div>
			)}
		</section>
	);
}
