"use client";

import { compactNumber } from "@hype/contracts/number-format";
import { cn } from "@hype/ui/lib/utils";
import {
	type KeyboardEvent,
	type PointerEvent,
	useId,
	useMemo,
	useState,
} from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { useHydrated } from "@/hooks/use-hydrated";
import { countLabel, formatCredits } from "@/lib/format";

import {
	bucketLabel,
	chartGeometry,
	nearestIndex,
	type PricePoint,
	type PriceRange,
	timeTicks,
} from "./price-history";

/** Heights of the price plot and of the volume strip (also used by the axis). */
const PRICE_H = "h-52 sm:h-72";
const VOLUME_H = "h-10 sm:h-12";
const VIEW = "0 0 1000 1000";
/** A gridline label this close to the price tag (share of the plot) is hidden. */
const TAG_CLEARANCE = 0.07;

const pct = (fraction: number) => `${(fraction * 100).toFixed(2)}%`;

/** "$12" when every gridline is a whole dollar, else "$12.50"; "$12.3K" from $10K. */
const axisLabel = (cents: number, whole: boolean) =>
	whole ? `$${compactNumber(cents / 100)}` : formatCredits(cents);

const KEY_STEPS: Record<string, number> = {
	ArrowDown: -1,
	ArrowLeft: -1,
	ArrowRight: 1,
	ArrowUp: 1,
	PageDown: -10,
	PageUp: 10,
};

/** A dot on the line, in the plot's own coordinates (the SVG is stretched). */
function Marker({
	x,
	y,
	live = false,
}: {
	x: number;
	y: number;
	live?: boolean;
}) {
	return (
		<span
			aria-hidden="true"
			className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-text ring-2 ring-background"
			style={{ left: pct(x), top: pct(y) }}
		>
			{live ? (
				<span className="absolute inset-0 animate-ping rounded-full bg-brand-text opacity-60 motion-reduce:hidden" />
			) : null}
		</span>
	);
}

/**
 * Median sale price as a line with the number of sales as bars under it,
 * like the Steam Community Market chart. Dependency-free SVG, coloured by the
 * player's accent. Move the pointer, drag a finger or use the arrow keys to
 * read one bucket; `onActiveChange` reports it (null: nothing picked).
 */
export function PriceChart({
	points,
	range,
	active,
	onActiveChange,
}: {
	points: PricePoint[];
	range: PriceRange;
	active: number | null;
	onActiveChange: (index: number | null) => void;
}) {
	const gradientId = useId();
	const hydrated = useHydrated();
	const geo = useMemo(() => chartGeometry(points, range), [points, range]);
	const ticks = useMemo(() => timeTicks(points), [points]);
	const [dataOpen, setDataOpen] = useState(false);

	const lastIndex = points.length - 1;
	const shown = active ?? lastIndex;
	const point = points[shown];
	if (!point) {
		return null;
	}
	const { hi, lo, ticks: priceTicks } = geo.scale;
	const whole = priceTicks.every((t) => t % 100 === 0);
	const yOf = (cents: number) => 1 - (cents - lo) / Math.max(hi - lo, 1);
	const x = geo.xs[shown] ?? 0;
	const y = geo.ys[shown] ?? 0;
	const label = bucketLabel(point.t, range, hydrated);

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
			next = lastIndex;
		} else if (event.key in KEY_STEPS) {
			next = shown + (KEY_STEPS[event.key] ?? 0);
		}
		if (next !== null) {
			event.preventDefault();
			onActiveChange(Math.min(lastIndex, Math.max(0, next)));
		}
	};

	return (
		<div className="space-y-2">
			<div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2">
				<div
					aria-label="Price history. Use the arrow keys to read each point."
					aria-valuemax={lastIndex}
					aria-valuemin={0}
					aria-valuenow={shown}
					aria-valuetext={`${label}: median ${formatCredits(point.median)}, ${point.volume} sold`}
					className="relative cursor-crosshair touch-pan-y select-none rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
					onBlur={() => onActiveChange(null)}
					onKeyDown={onKeyDown}
					onPointerDown={pick}
					// A finger lifts right after a tap: keep its pick until focus moves on.
					onPointerLeave={(event) => {
						if (event.pointerType === "mouse") {
							onActiveChange(null);
						}
					}}
					onPointerMove={pick}
					role="slider"
					tabIndex={0}
				>
					<div className={cn("relative", PRICE_H)}>
						{priceTicks.map((tick) => (
							<span
								aria-hidden="true"
								className="absolute inset-x-0 h-px bg-foreground/10"
								key={tick}
								style={{ top: pct(yOf(tick)) }}
							/>
						))}
						<svg
							aria-hidden="true"
							className="market-chart-reveal absolute inset-0 size-full overflow-visible text-brand-text"
							key={`${range}-${points.length}`}
							preserveAspectRatio="none"
							viewBox={VIEW}
						>
							<defs>
								<linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
									<stop
										offset="0%"
										stopColor="currentColor"
										stopOpacity={0.3}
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
						{active === null ? (
							<Marker
								live
								x={geo.xs[lastIndex] ?? 0}
								y={geo.ys[lastIndex] ?? 0}
							/>
						) : (
							<Marker x={x} y={y} />
						)}
					</div>
					<div className={cn("relative mt-2", VOLUME_H)}>
						<svg
							aria-hidden="true"
							className="market-chart-bars absolute inset-0 size-full"
							key={`${range}-${points.length}`}
							preserveAspectRatio="none"
							viewBox={VIEW}
						>
							{geo.bars.map((bar, i) => {
								const height = bar > 0 ? Math.max(bar, 0.04) * 1000 : 0;
								return (
									<rect
										className={
											i === active ? "fill-brand-text" : "fill-brand-text/35"
										}
										height={height}
										// biome-ignore lint/suspicious/noArrayIndexKey: one bar per point, in a fixed order
										key={i}
										width={geo.barHalf * 2000}
										x={((geo.xs[i] ?? 0) - geo.barHalf) * 1000}
										y={1000 - height}
									/>
								);
							})}
						</svg>
					</div>
					{active === null ? null : (
						<span
							aria-hidden="true"
							className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-foreground/35"
							style={{ left: pct(x) }}
						/>
					)}
				</div>
				<div aria-hidden="true" className="text-[11px] text-muted-foreground">
					<div className={cn("relative min-w-11", PRICE_H)}>
						{priceTicks
							// The price tag of the shown point covers a gridline label.
							.filter((tick) => Math.abs(yOf(tick) - y) > TAG_CLEARANCE)
							.map((tick) => (
								<span
									className="absolute left-0 -translate-y-1/2 tabular-nums"
									key={tick}
									style={{ top: pct(yOf(tick)) }}
								>
									{axisLabel(tick, whole)}
								</span>
							))}
						<span
							className="absolute left-0 z-10 flex -translate-y-1/2 items-center gap-0.5 rounded-sm bg-brand px-1 py-px font-semibold text-brand-foreground tabular-nums"
							style={{ top: pct(y) }}
						>
							<CreditsIcon className="size-3 scale-100" />
							<Credits cents={point.median} />
						</span>
					</div>
					<div className={cn("mt-2 flex items-end", VOLUME_H)}>Sold</div>
				</div>
				<div
					aria-hidden="true"
					className="relative mt-1.5 h-4 text-[11px] text-muted-foreground"
				>
					{ticks.map((tick, i) => (
						<span
							className={cn(
								"absolute top-0 whitespace-nowrap",
								// Phones have room for every other date.
								i % 2 === (ticks.length - 1) % 2 ? "" : "max-sm:hidden"
							)}
							key={tick.label + tick.x}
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
				className="motion-details text-xs"
				onToggle={(event) => setDataOpen(event.currentTarget.open)}
			>
				<summary className="w-fit cursor-pointer rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
					Show data
				</summary>
				{dataOpen ? (
					<div className="mt-2 max-h-64 overflow-auto rounded-xl bg-muted">
						<table className="w-full text-left tabular-nums">
							<caption className="sr-only">
								Median sale price and items sold per{" "}
								{range === "7d" ? "hour" : "day"}
							</caption>
							<thead className="sticky top-0 bg-muted">
								<tr>
									<th className="px-2 py-1 font-medium" scope="col">
										{range === "7d" ? "Hour" : "Day"}
									</th>
									<th className="px-2 py-1 text-right font-medium" scope="col">
										Median price
									</th>
									<th className="px-2 py-1 text-right font-medium" scope="col">
										Sold
									</th>
								</tr>
							</thead>
							<tbody>
								{points
									.map((p) => (
										<tr className="even:bg-background/50" key={p.t}>
											<th className="px-2 py-1 font-normal" scope="row">
												{bucketLabel(p.t, range, hydrated)}
											</th>
											<td className="px-2 py-1 text-right">
												<Credits cents={p.median} />
											</td>
											<td className="px-2 py-1 text-right">
												{countLabel(p.volume, "item")}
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
