"use client";

import { compactNumber } from "@hype/contracts/number-format";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";
import { LineChartIcon } from "lucide-react";
import { useId, useState } from "react";
import { Coin3D } from "@/components/core/coin/coin-3d";
import { Credits } from "@/components/core/num";
import { useHydrated } from "@/hooks/use-hydrated";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";

import { PriceChart } from "./price-chart";
import {
	bucketLabel,
	PRICE_RANGES,
	type PriceRange,
	summarize,
} from "./price-history";
import { TrendChip } from "./trend-chip";
import type { PriceHistoryState } from "./types";

const isRange = (value: unknown): value is PriceRange =>
	PRICE_RANGES.some((r) => r.value === value);

/**
 * "Price history": the median sale price over 7 days, 30 days or all time.
 * The big number is the newest median until a point of the chart is
 * picked; then it reads that hour or day.
 */
/** What an empty chart says about the picked range. */
function emptyTitle(
	everything: boolean,
	range: PriceRange,
	t: Translate
): string {
	if (everything) {
		return t("No sales yet");
	}
	return range === "30d" ? t("No sales in 30 days") : t("No sales in 7 days");
}

export function PriceHistoryCard({
	points,
	range,
	loading = false,
	onRangeChange,
	neverSold = false,
}: PriceHistoryState & {
	/** The item has no sale at all: say so, whatever the range. */
	neverSold?: boolean;
}) {
	const t = useT();
	const headingId = useId();
	const hydrated = useHydrated();
	const [active, setActive] = useState<number | null>(null);
	const summary = summarize(points);
	// A pick made in another range may be past the end of this one.
	const picked = active === null ? undefined : points[active];
	const everything = neverSold || range === "all";
	const period =
		PRICE_RANGES.find((r) => r.value === range)?.period ?? "in 7 days";

	return (
		<section
			aria-busy={loading || undefined}
			aria-labelledby={headingId}
			className="rounded-2xl bg-card px-4 pt-4.5 pb-4"
		>
			<div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 pb-4">
				<div className="min-w-0">
					{/* The title of the Panels beside it (#5405). */}
					<h2 className="font-semibold text-sm" id={headingId}>
						{t("Price history")}
					</h2>
					{summary ? (
						<>
							<p className="mt-1 flex items-center gap-2 font-display font-extrabold text-4xl tabular-nums leading-none">
								<Coin3D size={36} />
								<Credits bare cents={picked?.median ?? summary.last} />
							</p>
							<p className="mt-2 flex min-h-5 flex-wrap items-center gap-x-2 text-sm">
								{picked ? (
									<span className="text-muted-foreground">
										{picked.volume === 1
											? t("{when}, median of 1 sale", {
													when: bucketLabel(picked.t, range, hydrated),
												})
											: t("{when}, median of {count} sales", {
													count: compactNumber(picked.volume),
													when: bucketLabel(picked.t, range, hydrated),
												})}
									</span>
								) : (
									<>
										<TrendChip pct={summary.changePct} />
										<span className="text-muted-foreground">
											{t(period)},{" "}
											{summary.volume === 1
												? t("1 sale")
												: t("{count} sales", {
														count: compactNumber(summary.volume),
													})}
										</span>
										<span className="text-muted-foreground max-sm:basis-full">
											High <Credits cents={summary.high} />, low{" "}
											<Credits cents={summary.low} />
										</span>
									</>
								)}
							</p>
						</>
					) : null}
				</div>
				<ToggleGroup
					aria-label={t("Range")}
					className="-mt-1"
					onValueChange={(value) => {
						if (isRange(value[0])) {
							setActive(null);
							onRangeChange(value[0]);
						}
					}}
					size="sm"
					value={[range]}
					variant="outline"
				>
					{PRICE_RANGES.map((r) => (
						<ToggleGroupItem
							className="aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand"
							key={r.value}
							value={r.value}
						>
							{t(r.label)}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			</div>
			{summary ? (
				<div
					className={cn(
						"transition-opacity duration-200",
						loading && "opacity-40"
					)}
				>
					<PriceChart
						active={picked ? active : null}
						onActiveChange={setActive}
						points={points}
						range={range}
					/>
				</div>
			) : (
				<div className="flex h-52 flex-col items-center justify-center gap-2 rounded-xl bg-muted text-center sm:h-72">
					<LineChartIcon
						aria-hidden="true"
						className="size-6 text-muted-foreground"
					/>
					<p className="font-medium text-sm">
						{emptyTitle(everything, range, t)}
					</p>
					<p className="max-w-64 text-muted-foreground text-xs">
						{everything
							? t("The chart starts with the first sale of this item.")
							: t("Pick a longer range to see older sales.")}
					</p>
				</div>
			)}
		</section>
	);
}
