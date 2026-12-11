"use client";

import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";
import { LineChartIcon } from "lucide-react";
import { useId, useState } from "react";

import { Coin3D } from "@/components/core/coin/coin-3d";
import { useHydrated } from "@/components/servers/sparkline-chart";
import { countLabel, formatCredits } from "@/lib/format";

import { PriceChart } from "./price-chart";
import type { PriceRange } from "./price-history";
import { bucketLabel, PRICE_RANGES, summarize } from "./price-history";
import { TrendChip } from "./trend-chip";
import type { PriceHistoryState } from "./types";

const isRange = (value: unknown): value is PriceRange =>
	PRICE_RANGES.some((r) => r.value === value);

/**
 * "Price history": the median sale price over 7 days, 30 days or all time.
 * The big number is the newest median until a point of the chart is
 * picked; then it reads that hour or day.
 */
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
			className="rounded-2xl bg-card p-4 sm:p-5"
		>
			<div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 pb-4">
				<div className="min-w-0">
					<h2
						className="font-medium text-muted-foreground text-sm"
						id={headingId}
					>
						Price history
					</h2>
					{summary ? (
						<>
							<p className="mt-1 flex items-center gap-2 font-display font-extrabold text-4xl tabular-nums leading-none">
								<Coin3D size={36} />
								{formatCredits(picked?.median ?? summary.last)}
							</p>
							<p className="mt-2 flex min-h-5 flex-wrap items-center gap-x-2 text-sm">
								{picked ? (
									<span className="text-muted-foreground">
										{bucketLabel(picked.t, range, hydrated)}, median of{" "}
										{countLabel(picked.volume, "sale")}
									</span>
								) : (
									<>
										<TrendChip pct={summary.changePct} />
										<span className="text-muted-foreground">
											{period}, {countLabel(summary.volume, "sale")}
										</span>
										<span className="text-muted-foreground max-sm:basis-full">
											High {formatCredits(summary.high)}, low{" "}
											{formatCredits(summary.low)}
										</span>
									</>
								)}
							</p>
						</>
					) : null}
				</div>
				<ToggleGroup
					aria-label="Range"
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
							{r.label}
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
						{everything ? "No sales yet" : `No sales ${period}`}
					</p>
					<p className="max-w-64 text-muted-foreground text-xs">
						{everything
							? "The chart starts with the first sale of this item."
							: "Pick a longer range to see older sales."}
					</p>
				</div>
			)}
		</section>
	);
}
