"use client";

import { cn } from "@hype/ui/lib/utils";
import { useId, useState, useSyncExternalStore } from "react";

import { chartGeometry, peakLabel, pluralUnit } from "./sparkline-geometry";

export interface ChartPoint {
	label: string;
	value: number;
}

const W = 600;
const PAD_X = 4;
const PAD_Y = 8;

const subscribeNothing = () => () => undefined;

/** false during SSR and hydration, true once mounted in the browser. */
export function useHydrated(): boolean {
	return useSyncExternalStore(
		subscribeNothing,
		() => true,
		() => false
	);
}

/** Dependency-free responsive line chart (monochrome, hover readout). */
export function LineChart({
	points,
	height = 160,
	className,
	unit = "players",
}: {
	points: ChartPoint[];
	height?: number;
	className?: string;
	unit?: string;
}) {
	const gradientId = useId();
	const [hover, setHover] = useState<number | null>(null);
	if (points.length === 0) {
		return (
			<div
				className={cn(
					"bg-tint text-muted-foreground flex items-center justify-center rounded-md text-xs",
					className
				)}
				style={{ height }}
			>
				No data yet
			</div>
		);
	}
	const values = points.map((p) => p.value);
	const { area, line, step, x } = chartGeometry(values, {
		height,
		padX: PAD_X,
		padY: PAD_Y,
		width: W,
	});
	const active = hover === null ? null : points[hover];

	return (
		<div className={cn("relative", className)}>
			{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: hover only drives a decorative readout; the values are also summarised as text below */}
			<svg
				aria-label={`Chart of ${unit}`}
				className="text-foreground w-full"
				onMouseLeave={() => setHover(null)}
				onMouseMove={(event) => {
					const rect = event.currentTarget.getBoundingClientRect();
					const rel = ((event.clientX - rect.left) / rect.width) * W;
					const idx = step > 0 ? Math.round((rel - PAD_X) / step) : 0;
					setHover(Math.min(points.length - 1, Math.max(0, idx)));
				}}
				preserveAspectRatio="none"
				role="img"
				style={{ height }}
				viewBox={`0 0 ${W} ${height}`}
			>
				<defs>
					<linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
						<stop offset="0%" stopColor="currentColor" stopOpacity={0.18} />
						<stop offset="100%" stopColor="currentColor" stopOpacity={0} />
					</linearGradient>
				</defs>
				<path d={area} fill={`url(#${gradientId})`} />
				<path
					d={line}
					fill="none"
					stroke="currentColor"
					strokeWidth={1.5}
					vectorEffect="non-scaling-stroke"
				/>
				{hover !== null && active && step > 0 ? (
					<line
						stroke="currentColor"
						strokeDasharray="3 3"
						strokeOpacity={0.4}
						vectorEffect="non-scaling-stroke"
						x1={x(hover)}
						x2={x(hover)}
						y1={0}
						y2={height}
					/>
				) : null}
			</svg>
			<div className="text-muted-foreground mt-1 flex items-center justify-between text-[11px] tabular-nums">
				<span>{points[0]?.label}</span>
				<span className="text-foreground">
					{active
						? `${active.label} · ${active.value} ${pluralUnit(active.value, unit)}`
						: peakLabel(values, unit)}
				</span>
				<span>{points.at(-1)?.label}</span>
			</div>
		</div>
	);
}
