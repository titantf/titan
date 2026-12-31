import { compactNumber } from "@hype/contracts/number-format";
import type { ReactNode } from "react";
import { Credits } from "@/components/core/num";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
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

const money = (cents: number | null, t: Translate) =>
	cents === null ? (
		t("None")
	) : (
		<span className="inline-flex items-center gap-1">
			<Credits cents={cents} />
		</span>
	);

/** The four numbers a buyer or seller checks before the chart. */
/** "3 items wanted": how much the open buy orders ask for. */
export const wantedNote = (wanted: number, t: Translate) =>
	wanted === 1
		? t("1 item wanted")
		: t("{count} items wanted", { count: compactNumber(wanted) });

export function MarketStats({ summary }: { summary: MarketSummary }) {
	const t = useT();
	return (
		<dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
			<Stat
				label={t("Median price, 24 hours")}
				note={summary.median24h === null ? t("No sales today") : undefined}
				value={money(summary.median24h, t)}
			/>
			<Stat
				label={t("Sold, 24 hours")}
				note={`${compactNumber(summary.volume7d)} ${t("in 7 days")}`}
				value={
					summary.volume24h === 1
						? t("1 item")
						: t("{count} items", { count: compactNumber(summary.volume24h) })
				}
			/>
			<Stat
				label={t("Price, 7 days")}
				note={summary.change7dPct === null ? t("Not enough sales") : undefined}
				value={
					summary.change7dPct === null ? (
						t("None")
					) : (
						<TrendChip pct={summary.change7dPct} />
					)
				}
			/>
			<Stat
				label={t("Top buy order")}
				note={
					summary.ordersWanted > 0
						? wantedNote(summary.ordersWanted, t)
						: t("No buy orders")
				}
				value={money(summary.topOrder, t)}
			/>
		</dl>
	);
}
