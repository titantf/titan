"use client";

// "Views over time" of a post against the author's typical post (#790):
// views so far at each point since posting, as two lines.
import type { PostInsights } from "@hype/contracts/social-insights";
import { cn } from "@hype/ui/lib/utils";
import { useId } from "react";

const W = 300;
const H = 120;
// Labels sit outside the SVG (HTML), so they keep their size at any width.
const PAD = { bottom: 2, left: 2, right: 2, top: 2 };

type Point = PostInsights["series"][number];

/** The words around the lines: a post's by default, a forum thread's (#1213). */
export interface ChartLabels {
	/** "post": in "typical post 12". */
	noun: string;
	/** The solid line. */
	self: string;
	/** The dashed line. */
	typical: string;
	/** Instead of the dashed line's legend while there is none. */
	typicalHint: string;
	/** What is counted: "views". */
	unit: string;
}

export const POST_CHART_LABELS: ChartLabels = {
	noun: "post",
	self: "This post",
	typical: "Your typical post",
	typicalHint: "Your typical post shows once you have 3 earlier posts.",
	unit: "views",
};

/** The same for staff, who read someone else's post (#1528). */
export const STAFF_POST_CHART_LABELS: ChartLabels = {
	...POST_CHART_LABELS,
	typical: "This player's typical post",
	typicalHint:
		"This player's typical post shows once they have 3 earlier posts.",
};

/** "3h", "2d 4h": an age on the time axis. */
export function ageLabel(hours: number): string {
	if (hours < 24) {
		return `${hours}h`;
	}
	const days = Math.floor(hours / 24);
	const rest = hours % 24;
	return rest ? `${days}d ${rest}h` : `${days}d`;
}

/** A round top for the value axis: 1, 2, 5, 10, 20, 50... */
function niceMax(value: number): number {
	if (value <= 1) {
		return 1;
	}
	const step = 10 ** Math.floor(Math.log10(value));
	for (const m of [1, 2, 5, 10]) {
		if (value <= m * step) {
			return m * step;
		}
	}
	return 10 * step;
}

function pathOf(
	points: Point[],
	pick: (p: Point) => number | null,
	x: (hour: number) => number,
	y: (value: number) => number
): string {
	let d = "";
	let open = false;
	for (const p of points) {
		const v = pick(p);
		if (v === null) {
			open = false;
			continue;
		}
		d += `${open ? "L" : "M"}${x(p.hour).toFixed(1)},${y(v).toFixed(1)}`;
		open = true;
	}
	return d;
}

export function ViewsChart({
	series,
	className,
	labels = POST_CHART_LABELS,
}: {
	series: PostInsights["series"];
	className?: string;
	labels?: ChartLabels;
}) {
	const titleId = useId();
	const last = series.at(-1)?.hour ?? 1;
	const top = niceMax(
		Math.max(1, ...series.flatMap((p) => [p.post ?? 0, p.typical ?? 0]))
	);
	const x = (hour: number) =>
		PAD.left + (hour / Math.max(1, last)) * (W - PAD.left - PAD.right);
	const y = (value: number) =>
		PAD.top + (1 - value / top) * (H - PAD.top - PAD.bottom);
	const post = pathOf(series, (p) => p.post, x, y);
	const typical = pathOf(series, (p) => p.typical, x, y);
	const reached = [...series].reverse().find((p) => p.post !== null);
	const typicalAt = series.find((p) => p.hour === reached?.hour)?.typical;
	const summary = `${reached?.post ?? 0} ${labels.unit} after ${ageLabel(reached?.hour ?? 0)}${
		typicalAt === null || typicalAt === undefined
			? ""
			: `, typical ${labels.noun} ${Math.round(typicalAt)}`
	}`;
	return (
		<figure className={cn("space-y-2", className)}>
			<div className="space-y-1 text-[11px] text-muted-foreground">
				<p aria-hidden className="text-right tabular-nums">
					{top}
				</p>
				<svg
					aria-labelledby={titleId}
					className="h-auto w-full overflow-visible"
					role="img"
					viewBox={`0 0 ${W} ${H}`}
				>
					<title id={titleId}>{summary}</title>
					{[0, 0.5, 1].map((f) => (
						<line
							className="stroke-border"
							key={f}
							strokeDasharray={f === 0 ? undefined : "2 3"}
							vectorEffect="non-scaling-stroke"
							x1={PAD.left}
							x2={W - PAD.right}
							y1={y(top * f)}
							y2={y(top * f)}
						/>
					))}
					{typical ? (
						<path
							className="stroke-muted-foreground"
							d={typical}
							fill="none"
							strokeDasharray="4 3"
							strokeWidth={1.5}
							vectorEffect="non-scaling-stroke"
						/>
					) : null}
					{post ? (
						<path
							className="stroke-foreground"
							d={post}
							fill="none"
							strokeLinejoin="round"
							strokeWidth={2}
							vectorEffect="non-scaling-stroke"
						/>
					) : null}
				</svg>
				<p aria-hidden className="flex justify-between">
					<span>Posted</span>
					<span>{ageLabel(last)}</span>
				</p>
			</div>
			<figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs">
				<span className="flex items-center gap-1.5">
					<span aria-hidden className="h-0.5 w-4 rounded-full bg-foreground" />
					{labels.self}
				</span>
				{typical ? (
					<span className="flex items-center gap-1.5">
						<span
							aria-hidden
							className="w-4 border-muted-foreground border-t-[1.5px] border-dashed"
						/>
						{labels.typical}
					</span>
				) : (
					<span>{labels.typicalHint}</span>
				)}
			</figcaption>
		</figure>
	);
}
