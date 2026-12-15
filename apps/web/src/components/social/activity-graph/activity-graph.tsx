"use client";

import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";
import {
	type KeyboardEvent,
	type PointerEvent,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import { StreakChip } from "@/components/streaks/streak-fire";
import type { StreakAuthor } from "@/components/streaks/streak-tiers-dialog";

import type { ProfileActivity } from "../types";
import {
	buildGraph,
	cellLabel,
	hasXp,
	type Level,
	type Metric,
	moveCell,
	summaryLabel,
	WEEKS,
} from "./graph-model";

/** Sizes of the graph on the owner's own site: 11 px blocks, 3 px apart, 2 px corners. */
const BLOCK = 11;
const STEP = 14;
const LEFT = 28;
const TOP = 16;
const WIDTH = LEFT + WEEKS * STEP - 3;
const HEIGHT = TOP + 7 * STEP - 3;

/** Shades in the player's accent; an empty day is a faint fill, not a hole. */
const SHADE: Record<Level, { fill: string; swatch: string }> = {
	0: { fill: "fill-foreground/8", swatch: "bg-foreground/8" },
	1: { fill: "fill-brand-text/30", swatch: "bg-brand-text/30" },
	2: { fill: "fill-brand-text/50", swatch: "bg-brand-text/50" },
	3: { fill: "fill-brand-text/75", swatch: "bg-brand-text/75" },
	4: { fill: "fill-brand-text", swatch: "bg-brand-text" },
};

const DAY_NAMES = [
	{ label: "Mon", row: 1 },
	{ label: "Wed", row: 3 },
	{ label: "Fri", row: 5 },
];

/**
 * A year of a player's play as a contribution graph: one square per UTC day,
 * darker for more hours played (or XP earned, when the player has XP days).
 * Kept as bare as the graph on the owner's own site: the grid, one sentence,
 * the Less to More legend. Pointing at a day, tapping it or moving with the
 * arrow keys swaps the sentence for that day.
 */
export function ActivityGraph({
	activity,
	author,
}: {
	activity: ProfileActivity;
	/** The player: with it, the play streak chip (it opens the tiers). */
	author?: StreakAuthor;
}) {
	const xp = hasXp(activity);
	const [picked, setPicked] = useState<number | null>(null);
	const [wanted, setWanted] = useState<Metric>("hours");
	const metric: Metric = xp ? wanted : "hours";
	const scroller = useRef<HTMLDivElement>(null);
	const graph = useMemo(() => buildGraph(activity, metric), [activity, metric]);
	// The streak always counts days played (hours), whichever metric is drawn.
	const streak = useMemo(
		() => buildGraph(activity, "hours").currentStreak,
		[activity]
	);
	const cell = picked === null ? undefined : graph.cells[picked];

	// On a narrow screen the graph scrolls sideways: start at today.
	useEffect(() => {
		const node = scroller.current;
		if (node) {
			node.scrollLeft = node.scrollWidth;
		}
	}, []);

	const pick = (event: PointerEvent<SVGSVGElement>) => {
		const index = (event.target as SVGElement).getAttribute("data-day");
		if (index !== null) {
			setPicked(Number(index));
		}
	};
	const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
		if (event.key === "Escape") {
			setPicked(null);
			return;
		}
		if (event.key.startsWith("Arrow")) {
			event.preventDefault();
			setPicked((current) =>
				moveCell(
					current ?? graph.cells.length - 1,
					event.key,
					graph.cells.length
				)
			);
		}
	};

	return (
		<section
			aria-labelledby="activity-graph-title"
			className="rounded-xl bg-card p-4 sm:p-5"
		>
			<div className="flex min-h-8 flex-wrap items-center justify-between gap-3 pb-2">
				<h2 className="font-semibold text-sm" id="activity-graph-title">
					The last 12 months
				</h2>
				<div className="flex flex-wrap items-center gap-2">
					{author ? <StreakChip author={author} days={streak} long /> : null}
					{xp ? (
						<ToggleGroup
							aria-label="Show"
							onValueChange={(value) => {
								if (value[0] === "hours" || value[0] === "xp") {
									setWanted(value[0]);
								}
							}}
							size="sm"
							value={[metric]}
						>
							{(["hours", "xp"] as const).map((value) => (
								<ToggleGroupItem
									className="aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand"
									key={value}
									value={value}
								>
									{value === "hours" ? "Hours" : "XP"}
								</ToggleGroupItem>
							))}
						</ToggleGroup>
					) : null}
				</div>
			</div>
			<div
				className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none]"
				ref={scroller}
			>
				{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: the graph is one keyboard stop; arrows move the day, the line below reads it */}
				<svg
					aria-describedby="activity-graph-readout"
					aria-label={
						metric === "xp"
							? "XP earned per day. Arrow keys move day by day."
							: "Hours played per day. Arrow keys move day by day."
					}
					// Fills the card on a wide screen (the blocks grow a little, like
					// GitHub's own graph); never smaller than its drawn size, so on a
					// phone it scrolls instead of shrinking to dots.
					className="mx-auto block h-auto w-full max-w-[1000px] rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-card"
					onBlur={() => setPicked(null)}
					onKeyDown={onKeyDown}
					onPointerDown={pick}
					onPointerLeave={(event) => {
						if (event.pointerType === "mouse") {
							setPicked(null);
						}
					}}
					onPointerMove={pick}
					role="img"
					style={{ minWidth: WIDTH }}
					// biome-ignore lint/a11y/noNoninteractiveTabindex: see above
					tabIndex={0}
					viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
				>
					<g className="fill-muted-foreground text-[10px]">
						{graph.months.map((month) => (
							<text
								key={`${month.label}-${month.week}`}
								x={LEFT + month.week * STEP}
								y={9}
							>
								{month.label}
							</text>
						))}
						{DAY_NAMES.map((day) => (
							<text key={day.label} x={0} y={TOP + day.row * STEP + 9}>
								{day.label}
							</text>
						))}
					</g>
					{graph.cells.map((c, index) => (
						<rect
							className={cn(
								SHADE[c.level].fill,
								index === picked && "stroke-2 stroke-foreground"
							)}
							data-day={index}
							height={BLOCK}
							key={c.date}
							rx={2}
							width={BLOCK}
							x={LEFT + c.week * STEP}
							y={TOP + c.day * STEP}
						/>
					))}
				</svg>
			</div>
			<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-3 text-xs">
				<p
					aria-live="polite"
					className={cn(
						"tabular-nums",
						cell ? "text-foreground" : "text-muted-foreground"
					)}
					id="activity-graph-readout"
					role="status"
				>
					{cell ? cellLabel(cell, metric) : summaryLabel(graph, metric)}
				</p>
				<p
					aria-hidden="true"
					className="flex items-center gap-1 text-muted-foreground"
				>
					Less
					{([0, 1, 2, 3, 4] as const).map((level) => (
						<span
							className={cn("size-[11px] rounded-[2px]", SHADE[level].swatch)}
							key={level}
						/>
					))}
					More
				</p>
			</div>
		</section>
	);
}
