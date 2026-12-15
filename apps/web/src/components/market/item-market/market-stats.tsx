import type { ReactNode } from "react";

import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { countLabel } from "@/lib/format";
import { TrendChip } from "./trend-chip";
import type { MarketSummary } from "./types";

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
		<div className="rounded-2xl bg-card px-4 py-3">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="mt-0.5 font-semibold text-lg tabular-nums leading-tight">
				{value}
			</dd>
			{note ? <dd className="text-muted-foreground text-xs">{note}</dd> : null}
		</div>
	);
}

const money = (cents: number | null) =>
	cents === null ? (
		"None"
	) : (
		<span className="inline-flex items-center gap-1">
			<CreditsIcon className="size-4.5" />
			<Credits cents={cents} />
		</span>
	);

/** The four numbers a buyer or seller checks before the chart. */
export function MarketStats({ summary }: { summary: MarketSummary }) {
	return (
		<dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
			<Stat
				label="Median price, 24 hours"
				note={summary.median24h === null ? "No sales today" : undefined}
				value={money(summary.median24h)}
			/>
			<Stat
				label="Sold, 24 hours"
				value={countLabel(summary.volume24h, "item")}
			/>
			<Stat
				label="Price, 7 days"
				note={summary.change7dPct === null ? "Not enough sales" : undefined}
				value={<TrendChip pct={summary.change7dPct} />}
			/>
			<Stat
				label="Top buy order"
				note={
					summary.ordersWanted > 0
						? `${countLabel(summary.ordersWanted, "item")} wanted`
						: "No buy orders"
				}
				value={money(summary.topOrder)}
			/>
		</dl>
	);
}
