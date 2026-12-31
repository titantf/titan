"use client";

import type { SeriesPoint } from "@hype/contracts/stats";
import { cn } from "@hype/ui/lib/utils";
import { useEffect, useRef, useState } from "react";

import { fmt, fmt1 } from "./format";
import { statNum } from "./stat-num";

interface Series {
	decimals?: boolean;
	key: string;
	label: string;
	muted?: boolean;
	/** Writes a value, in place of `decimals`. */
	text?: (value: number) => string;
}

/**
 * Secondary-series colour: muted-foreground at full opacity (≥ 3:1 on the
 * card in both themes, WCAG 1.4.11) — the old `/30` tint was ~1.5:1. Bars are
 * told apart by a hatch, lines by a dash (not by colour alone).
 */
export const MUTED_SERIES_CLASS = "bg-muted-foreground";
const HATCH =
	"repeating-linear-gradient(135deg, transparent 0 2px, var(--card) 2px 3px)";

const valueText = (s: Series, v: number) =>
	s.text?.(v) ?? (s.decimals ? fmt1(v) : fmt(v));

/** Accessible name of a chart: what it plots and over which range. */
export function chartLabel(
	title: string | undefined,
	data: SeriesPoint[],
	series: Series[],
	formatLabel: (l: string) => string = (l) => l
): string {
	const what = series.map((s) => s.label).join(" and ");
	const from = formatLabel(data[0]?.label ?? "");
	const to = formatLabel(data.at(-1)?.label ?? "");
	const head = title ? `${title}: ${what}` : what;
	return from && to ? `${head}, ${from} to ${to}` : head;
}

interface ChartValues {
	caption: string;
	data: SeriesPoint[];
	formatLabel?: (label: string) => string;
	series: Series[];
}

/**
 * "Show data" disclosure: the values behind a chart as a table, so they do
 * not live only in hover titles (keyboard / touch / screen readers). The table
 * is drawn when it is first opened: a daily chart has a row for every day
 * since the servers opened, thousands of elements that few people look at.
 */
export function ChartData(values: ChartValues) {
	const fold = useRef<HTMLDetailsElement>(null);
	const [opened, setOpened] = useState(false);
	// It can be opened before the page listens.
	useEffect(() => {
		if (fold.current?.open) {
			setOpened(true);
		}
	}, []);
	return (
		<details
			className="motion-details text-xs"
			onToggle={(event) => {
				if (event.currentTarget.open) {
					setOpened(true);
				}
			}}
			ref={fold}
		>
			<summary className="w-fit cursor-pointer rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
				Show data
			</summary>
			{opened ? <ChartTable {...values} /> : null}
		</details>
	);
}

/** The values of a chart, a row for each period. */
export function ChartTable({
	caption,
	data,
	formatLabel = (l: string) => l,
	series,
}: ChartValues) {
	return (
		<div className="scroll-fade-b mt-2 max-h-64 overflow-auto rounded-md border">
			<table className="w-full text-left">
				<caption className="sr-only">{caption}</caption>
				<thead className="sticky top-0 bg-card">
					<tr>
						<th className="px-2 py-1 font-medium" scope="col">
							Period
						</th>
						{series.map((s) => (
							<th
								className="px-2 py-1 text-right font-medium"
								key={s.key}
								scope="col"
							>
								{s.label}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{data.map((d) => (
						<tr className="border-t" key={d.key}>
							<th className="px-2 py-1 font-normal" scope="row">
								{formatLabel(d.label)}
							</th>
							{series.map((s) => (
								<td
									className="px-2 py-1 text-right font-mono tabular-nums"
									key={s.key}
								>
									{valueText(s, d.values[s.key] ?? 0)}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/**
 * Dependency-free vertical bar chart (CSS). Monochrome: the primary series in
 * foreground, a secondary series (e.g. bots / playtime) hatched in muted ink.
 */
export function BarChart({
	data,
	series,
	height = 140,
	className,
	title,
}: {
	data: SeriesPoint[];
	series: Series[];
	height?: number;
	className?: string;
	/** What the chart shows (its accessible name). */
	title?: string;
}) {
	if (data.length === 0) {
		return (
			<div
				className={cn(
					"flex items-center justify-center rounded-lg bg-tint text-muted-foreground text-xs",
					className
				)}
				style={{ height }}
			>
				No data
			</div>
		);
	}
	// Each series is scaled to its own peak (sessions vs hours differ by orders of magnitude).
	const peak = Object.fromEntries(
		series.map((s) => [
			s.key,
			Math.max(0, ...data.map((d) => d.values[s.key] ?? 0)) || 1,
		])
	);
	const label = chartLabel(title, data, series);
	return (
		<div className={cn("space-y-1.5", className)}>
			<div
				aria-label={label}
				className="flex items-end gap-px"
				role="img"
				style={{ height }}
			>
				{data.map((d) => (
					<div
						className="group relative flex h-full min-w-0 flex-1 items-end gap-px"
						key={d.key}
						title={`${d.label}\n${series
							.map((s) => `${s.label}: ${valueText(s, d.values[s.key] ?? 0)}`)
							.join("\n")}`}
					>
						{series.map((s) => (
							<div
								className={cn(
									"min-w-0 flex-1 rounded-t-[2px] transition-opacity group-hover:opacity-80",
									s.muted ? MUTED_SERIES_CLASS : "bg-foreground"
								)}
								key={s.key}
								style={{
									backgroundImage: s.muted ? HATCH : undefined,
									height: `${Math.max(1, ((d.values[s.key] ?? 0) / (peak[s.key] ?? 1)) * 100)}%`,
								}}
							/>
						))}
					</div>
				))}
			</div>
			<div className="flex justify-between gap-2 text-[10px] text-muted-foreground">
				<span className="truncate">{data[0]?.label}</span>
				<span className="truncate">{data.at(-1)?.label}</span>
			</div>
			<Legend series={series} />
			<ChartData caption={label} data={data} series={series} />
		</div>
	);
}

/** Line/area chart for dense time series (SVG, scales to width). */
export function AreaChart({
	data,
	series,
	height = 140,
	formatLabel = (l: string) => l,
	title,
}: {
	data: SeriesPoint[];
	series: Series[];
	height?: number;
	formatLabel?: (label: string) => string;
	/** What the chart shows (its accessible name). */
	title?: string;
}) {
	if (data.length < 2) {
		return (
			<div
				className="flex items-center justify-center rounded-lg bg-tint text-muted-foreground text-xs"
				style={{ height }}
			>
				No data
			</div>
		);
	}
	const width = 600;
	const max = Math.max(
		1,
		...series.map((s) => Math.max(...data.map((d) => d.values[s.key] ?? 0)))
	);
	const x = (i: number) => (i / (data.length - 1)) * width;
	const y = (v: number) => height - (v / max) * (height - 4);
	const label = `${chartLabel(title, data, series, formatLabel)}, peak ${fmt(max)}`;
	return (
		<div className="space-y-1.5">
			<svg
				aria-label={label}
				className="w-full overflow-visible"
				preserveAspectRatio="none"
				role="img"
				style={{ height }}
				viewBox={`0 0 ${width} ${height}`}
			>
				{series.map((s) => {
					const points = data
						.map(
							(d, i) =>
								`${x(i).toFixed(1)},${y(d.values[s.key] ?? 0).toFixed(1)}`
						)
						.join(" ");
					return (
						<g
							className={s.muted ? "text-muted-foreground" : "text-foreground"}
							key={s.key}
						>
							<polygon
								fill="currentColor"
								fillOpacity={0.08}
								points={`0,${height} ${points} ${width},${height}`}
							/>
							<polyline
								fill="none"
								points={points}
								stroke="currentColor"
								strokeDasharray={s.muted ? "4 3" : undefined}
								strokeWidth={1.5}
								vectorEffect="non-scaling-stroke"
							/>
						</g>
					);
				})}
			</svg>
			<div className="flex justify-between gap-2 text-[10px] text-muted-foreground">
				<span>{formatLabel(data[0]?.label ?? "")}</span>
				<span>peak {statNum(max)}</span>
				<span>{formatLabel(data.at(-1)?.label ?? "")}</span>
			</div>
			<Legend series={series} />
			<ChartData
				caption={label}
				data={data}
				formatLabel={formatLabel}
				series={series}
			/>
		</div>
	);
}

function Legend({ series }: { series: Series[] }) {
	if (series.length < 2) {
		return null;
	}
	return (
		<div className="flex gap-3 text-[11px] text-muted-foreground">
			{series.map((s) => (
				<span className="inline-flex items-center gap-1" key={s.key}>
					<span
						aria-hidden="true"
						className={cn(
							"size-2 rounded-[2px]",
							s.muted ? MUTED_SERIES_CLASS : "bg-foreground"
						)}
						style={s.muted ? { backgroundImage: HATCH } : undefined}
					/>
					{s.label}
				</span>
			))}
		</div>
	);
}
