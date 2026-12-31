"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
	type KeyboardEvent,
	type PointerEvent,
	useId,
	useMemo,
	useState,
} from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { QueryView } from "@/components/site/query-state";
import { useIsSample } from "@/components/site/skullet";
import { useViewerZone } from "@/hooks/use-viewer-zone";
import { api } from "@/lib/api-client";

import { SAMPLE_LEDGER_CHART } from "./exchange-sample";
import {
	axisLabels,
	dateTicks,
	dayLabel,
	ledgerGeometry,
	nearestIndex,
} from "./ledger-chart-geometry";
import {
	CURRENCY_LABELS,
	formatAmount,
	LEDGER_CURRENCIES,
} from "./ledger-format";
import { SignedAmount } from "./signed-amount";
import type { LedgerChart, LedgerCurrency } from "./types";

const PLOT_H = "h-40 sm:h-56";
const FLOW_H = "h-10 sm:h-12";
const VIEW = "0 0 1000 1000";

const pct = (fraction: number) => `${(fraction * 100).toFixed(2)}%`;

const KEY_STEPS: Record<string, number> = {
	ArrowDown: -1,
	ArrowLeft: -1,
	ArrowRight: 1,
	ArrowUp: 1,
	PageDown: -7,
	PageUp: 7,
};

function Plot({
	chart,
	active,
	onActiveChange,
}: {
	chart: LedgerChart;
	active: number | null;
	onActiveChange: (index: number | null) => void;
}) {
	const gradientId = useId();
	const [dataOpen, setDataOpen] = useState(false);
	const { currency, days } = chart;
	const geo = useMemo(() => ledgerGeometry(days), [days]);
	const ticks = useMemo(() => dateTicks(days, geo.xs), [days, geo.xs]);
	const last = days.length - 1;
	const shown = active ?? last;
	const day = days[shown];
	if (!day) {
		return null;
	}
	const { hi, lo, ticks: gridlines } = geo.scale;
	const gridLabels = axisLabels(currency, gridlines);
	const yOf = (value: number) => 1 - (value - lo) / Math.max(hi - lo, 1);
	const label = CURRENCY_LABELS[currency];

	const pick = (event: PointerEvent<HTMLDivElement>) => {
		const rect = event.currentTarget.getBoundingClientRect();
		const at = (event.clientX - rect.left) / Math.max(rect.width, 1);
		onActiveChange(nearestIndex(geo.xs, Math.min(1, Math.max(0, at))));
	};
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key === "Escape") {
			onActiveChange(null);
			return;
		}
		let next: number | null = null;
		if (event.key === "Home") {
			next = 0;
		} else if (event.key === "End") {
			next = last;
		} else if (event.key in KEY_STEPS) {
			next = shown + (KEY_STEPS[event.key] ?? 0);
		}
		if (next !== null) {
			event.preventDefault();
			onActiveChange(Math.min(last, Math.max(0, next)));
		}
	};

	return (
		<div className="space-y-2">
			<p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm tabular-nums">
				<span className="text-muted-foreground">{dayLabel(day.date)}</span>
				<span className="font-semibold">
					<CurrencyAmount amount={day.balance} currency={currency} />
				</span>
				<span className="text-success">
					In <SignedAmount currency={currency} delta={day.in} />
				</span>
				<span className="text-destructive">
					Out <SignedAmount currency={currency} delta={-day.out} />
				</span>
			</p>
			<div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2">
				<div
					aria-label={`${label} balance per day. Use the arrow keys to read each day.`}
					aria-valuemax={last}
					aria-valuemin={0}
					aria-valuenow={shown}
					aria-valuetext={`${dayLabel(day.date)}: balance ${formatAmount(currency, day.balance)}, in ${formatAmount(currency, day.in)}, out ${formatAmount(currency, day.out)}`}
					className="relative cursor-crosshair touch-pan-y select-none rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
					onBlur={() => onActiveChange(null)}
					onKeyDown={onKeyDown}
					onPointerDown={pick}
					onPointerLeave={(event) => {
						if (event.pointerType === "mouse") {
							onActiveChange(null);
						}
					}}
					onPointerMove={pick}
					role="slider"
					tabIndex={0}
				>
					<div className={cn("relative", PLOT_H)}>
						{gridlines.map((tick) => (
							<span
								aria-hidden="true"
								className="absolute inset-x-0 h-px bg-foreground/10"
								key={tick}
								style={{ top: pct(yOf(tick)) }}
							/>
						))}
						<svg
							aria-hidden="true"
							className="absolute inset-0 size-full overflow-visible text-brand-text"
							preserveAspectRatio="none"
							viewBox={VIEW}
						>
							<defs>
								<linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
									<stop
										offset="0%"
										stopColor="currentColor"
										stopOpacity={0.25}
									/>
									<stop
										offset="100%"
										stopColor="currentColor"
										stopOpacity={0}
									/>
								</linearGradient>
							</defs>
							<path d={geo.area} fill={`url(#${gradientId})`} />
							<path
								d={geo.line}
								fill="none"
								stroke="currentColor"
								strokeLinecap="round"
								strokeLinejoin="round"
								strokeWidth={2}
								vectorEffect="non-scaling-stroke"
							/>
						</svg>
						<span
							aria-hidden="true"
							className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-text ring-2 ring-background"
							style={{
								left: pct(geo.xs[shown] ?? 0),
								top: pct(geo.ys[shown] ?? 0),
							}}
						/>
					</div>
					<div className={cn("relative mt-2", FLOW_H)}>
						<span
							aria-hidden="true"
							className="absolute inset-x-0 top-1/2 h-px bg-foreground/10"
						/>
						<svg
							aria-hidden="true"
							className="absolute inset-0 size-full"
							preserveAspectRatio="none"
							viewBox={VIEW}
						>
							{days.map((d, i) => {
								const x = ((geo.xs[i] ?? 0) - geo.barHalf) * 1000;
								const width = geo.barHalf * 2000;
								const up =
									(geo.ins[i] ?? 0) > 0
										? Math.max(geo.ins[i] ?? 0, 0.06) * 500
										: 0;
								const down =
									(geo.outs[i] ?? 0) > 0
										? Math.max(geo.outs[i] ?? 0, 0.06) * 500
										: 0;
								const dim = active !== null && i !== active;
								return (
									<g className={dim ? "opacity-50" : undefined} key={d.date}>
										<rect
											className="fill-success"
											height={up}
											width={width}
											x={x}
											y={500 - up}
										/>
										<rect
											className="fill-destructive"
											height={down}
											width={width}
											x={x}
											y={500}
										/>
									</g>
								);
							})}
						</svg>
					</div>
					{active === null ? null : (
						<span
							aria-hidden="true"
							className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-foreground/35"
							style={{ left: pct(geo.xs[active] ?? 0) }}
						/>
					)}
				</div>
				<div aria-hidden="true" className="text-[11px] text-muted-foreground">
					{/* The labels below are absolute, so this hidden copy gives the
					    column the widest label's width: long full numbers stay inside
					    the card and never widen the page on phones. */}
					<div className="invisible h-0 overflow-hidden whitespace-nowrap tabular-nums">
						{gridlines.map((tick, i) => (
							<div key={tick}>{gridLabels[i]}</div>
						))}
					</div>
					<div className={cn("relative min-w-10", PLOT_H)}>
						{gridlines.map((tick, i) => (
							<span
								className="absolute left-0 -translate-y-1/2 whitespace-nowrap tabular-nums"
								key={tick}
								style={{ top: pct(yOf(tick)) }}
							>
								{gridLabels[i]}
							</span>
						))}
					</div>
					<div className={cn("mt-2 flex flex-col justify-between", FLOW_H)}>
						<span>In</span>
						<span>Out</span>
					</div>
				</div>
				<div
					aria-hidden="true"
					className="relative mt-1.5 h-4 text-[11px] text-muted-foreground"
				>
					{ticks.map((tick) => (
						<span
							className="absolute top-0 whitespace-nowrap"
							key={tick.label}
							style={{
								left: pct(tick.x),
								transform: `translateX(-${pct(tick.x)})`,
							}}
						>
							{tick.label}
						</span>
					))}
				</div>
			</div>
			<details
				className="text-xs"
				onToggle={(event) => setDataOpen(event.currentTarget.open)}
			>
				<summary className="w-fit cursor-pointer rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
					Show data
				</summary>
				{dataOpen ? (
					<div className="scroll-fade-b mt-2 max-h-64 overflow-auto rounded-xl bg-muted">
						<table className="w-full text-left tabular-nums">
							<caption className="sr-only">
								{label} balance, in and out per day
							</caption>
							<thead className="sticky top-0 bg-muted">
								<tr>
									<th className="px-2 py-1 font-medium" scope="col">
										Day
									</th>
									<th className="px-2 py-1 text-right font-medium" scope="col">
										In
									</th>
									<th className="px-2 py-1 text-right font-medium" scope="col">
										Out
									</th>
									<th className="px-2 py-1 text-right font-medium" scope="col">
										Balance
									</th>
								</tr>
							</thead>
							<tbody>
								{days
									.map((d) => (
										<tr className="even:bg-background/50" key={d.date}>
											<th className="px-2 py-1 font-normal" scope="row">
												{dayLabel(d.date)}
											</th>
											<td className="px-2 py-1 text-right">
												<CurrencyAmount amount={d.in} currency={currency} />
											</td>
											<td className="px-2 py-1 text-right">
												<CurrencyAmount amount={d.out} currency={currency} />
											</td>
											<td className="px-2 py-1 text-right">
												<CurrencyAmount
													amount={d.balance}
													currency={currency}
												/>
											</td>
										</tr>
									))
									.reverse()}
							</tbody>
						</table>
					</div>
				) : null}
			</details>
		</div>
	);
}

/**
 * Balance per day of one currency with what came in and went out under it,
 * for the dates of the history filters (the last 30 days without them).
 * Pick a day with the pointer, a finger or the arrow keys.
 */
export function LedgerChartPanel({
	currency,
	from,
	onCurrencyChange,
	path,
	to,
}: {
	currency: LedgerCurrency;
	from?: string;
	/** Left out where the page picks the currency: no second row of them. */
	onCurrencyChange?: (currency: LedgerCurrency) => void;
	/** `/api/commerce/ledger/chart` or the staff one of a player. */
	path: string;
	to?: string;
}) {
	const headingId = useId();
	const [active, setActive] = useState<number | null>(null);
	const timezone = useViewerZone();
	const isSample = useIsSample();
	const { data, error, isPending, refetch } = useQuery({
		// The skeleton of a whole page knows no dates yet: it would read, and then drop, another chart.
		enabled: !isSample,
		queryFn: () => api.get<LedgerChart>(path, { currency, from, timezone, to }),
		queryKey: [
			"commerce",
			"ledger",
			"chart",
			path,
			currency,
			from,
			to,
			timezone,
		],
	});
	return (
		<section
			aria-labelledby={headingId}
			className="mb-4 space-y-3 rounded-xl bg-card p-4"
		>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 className="font-semibold text-base" id={headingId}>
					{onCurrencyChange
						? "Balance over time"
						: `${CURRENCY_LABELS[currency]} over time`}
				</h2>
				{onCurrencyChange ? (
					<fieldset className="flex flex-wrap gap-1">
						<legend className="sr-only">Currency shown in the chart</legend>
						{LEDGER_CURRENCIES.map((c) => (
							<Button
								aria-pressed={c === currency}
								key={c}
								onClick={() => {
									setActive(null);
									onCurrencyChange(c);
								}}
								size="sm"
								type="button"
								variant={c === currency ? "secondary" : "ghost"}
							>
								{CURRENCY_LABELS[c]}
							</Button>
						))}
					</fieldset>
				) : null}
			</div>
			<QueryView
				data={data}
				empty={null}
				error={error}
				errorTitle="Couldn't load the chart"
				isEmpty={(chart) => chart.days.length === 0}
				label="Loading the chart"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE_LEDGER_CHART}
			>
				{(chart) => (
					<Plot active={active} chart={chart} onActiveChange={setActive} />
				)}
			</QueryView>
		</section>
	);
}
