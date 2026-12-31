"use client";

import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import {
	type KeyboardEvent,
	type PointerEvent,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { withCurrency } from "@/components/core/currency-amount";
import type { ProfileActivity } from "@/components/social/types";
import type { StreakAuthor } from "@/components/streaks/streak-tiers-dialog";
import {
	BLOCK,
	buildGraph,
	CORNER,
	cellAt,
	cellLabel,
	cellSpot,
	hasXp,
	type Metric,
	moveCell,
	STEP,
	shadePaths,
	summaryLabel,
	TOP,
	WEEKS,
} from "./graph-model";

const WIDTH = WEEKS * STEP - 3;
const HEIGHT = TOP + 7 * STEP - 3;
/** Space between a day and its tooltip, in px. */
const GAP = 6;

/**
 * Shades in the player's accent; an empty day is a faint fill, not a hole. The
 * shade is the opacity of the whole path: a see-through fill and line would
 * show darker where they overlap.
 */
const SHADES = [
	{ className: "fill-foreground stroke-foreground opacity-8", level: 0 },
	{ className: "fill-brand-text stroke-brand-text opacity-30", level: 1 },
	{ className: "fill-brand-text stroke-brand-text opacity-50", level: 2 },
	{ className: "fill-brand-text stroke-brand-text opacity-75", level: 3 },
	{ className: "fill-brand-text stroke-brand-text", level: 4 },
] as const;

/**
 * A year of a player's play as a contribution graph: one square per UTC day,
 * darker for more hours played (or XP earned, when the player has XP days).
 * As bare as GitHub's: one short total, small month names, the grid. Pointing
 * at a day, tapping it or moving with the arrow keys shows that day in a small
 * tooltip. The play streak lives in the profile header.
 */
export function ActivityGraph({
	activity,
}: {
	activity: ProfileActivity;
	/** No longer drawn here: the profile header shows the streak chip (#768). */
	author?: StreakAuthor;
}) {
	const xp = hasXp(activity);
	const [picked, setPicked] = useState<number | null>(null);
	const [wanted, setWanted] = useState<Metric>("hours");
	const metric: Metric = xp ? wanted : "hours";
	const box = useRef<HTMLElement>(null);
	const scroller = useRef<HTMLDivElement>(null);
	const grid = useRef<SVGSVGElement>(null);
	const tip = useRef<HTMLDivElement>(null);
	const graph = useMemo(() => buildGraph(activity, metric), [activity, metric]);
	const paths = useMemo(() => shadePaths(graph.cells), [graph]);
	const cell = picked === null ? undefined : graph.cells[picked];
	const label = cell ? cellLabel(cell, metric) : "";
	// Month names that would run off the right edge are left out.
	const months = graph.months.filter((month) => month.week <= WEEKS - 3);

	// On a narrow screen the graph scrolls sideways: start at today. Again when
	// its width changes: it may have had no width yet, or no need to scroll.
	useEffect(() => {
		const node = scroller.current;
		if (!node || typeof ResizeObserver === "undefined") {
			return;
		}
		let width = 0;
		const watch = new ResizeObserver(() => {
			if (node.clientWidth !== width) {
				width = node.clientWidth;
				node.scrollLeft = node.scrollWidth;
			}
		});
		watch.observe(node);
		return () => watch.disconnect();
	}, []);

	// A tap outside the graph closes the tooltip (a touch may never blur it).
	useEffect(() => {
		if (picked === null) {
			return;
		}
		const close = (event: Event) => {
			if (!grid.current?.contains(event.target as Node)) {
				setPicked(null);
			}
		};
		document.addEventListener("pointerdown", close);
		return () => document.removeEventListener("pointerdown", close);
	}, [picked]);

	/**
	 * Puts the tooltip over the picked day, inside the card: above the day, or
	 * below it when there is no room. A day the arrow keys moved off screen on
	 * a phone is scrolled into view first.
	 */
	const place = () => {
		const area = box.current;
		const node = scroller.current;
		const tipNode = tip.current;
		const day =
			picked === null
				? null
				: grid.current?.querySelector(`[data-day="${picked}"]`);
		if (!(area && node && tipNode && day)) {
			return;
		}
		const view = node.getBoundingClientRect();
		let spot = day.getBoundingClientRect();
		if (spot.left < view.left || spot.right > view.right) {
			node.scrollLeft +=
				spot.left < view.left
					? spot.left - view.left - STEP
					: spot.right - view.right + STEP;
			spot = day.getBoundingClientRect();
		}
		const frame = area.getBoundingClientRect();
		const width = tipNode.offsetWidth;
		const height = tipNode.offsetHeight;
		const left = Math.min(
			Math.max(spot.left + spot.width / 2 - frame.left - width / 2, 0),
			frame.width - width
		);
		const above = spot.top - frame.top - height - GAP;
		const top = above >= 0 ? above : spot.bottom - frame.top + GAP;
		tipNode.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
	};

	// Before paint, every render: the tooltip never shows in the wrong place.
	useLayoutEffect(place);

	const pick = (event: PointerEvent<SVGSVGElement>) => {
		const area = event.currentTarget.getBoundingClientRect();
		const index = cellAt(
			((event.clientX - area.left) / area.width) * WIDTH,
			((event.clientY - area.top) / area.height) * HEIGHT,
			graph.cells.length
		);
		if (index !== null) {
			setPicked(index);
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
			aria-label="Activity in the last year"
			className="relative rounded-xl bg-card p-4 sm:p-5"
			ref={box}
		>
			<div className="flex min-h-7 items-center justify-between gap-3 pb-2">
				<p
					className="text-muted-foreground text-xs tabular-nums"
					id="activity-graph-total"
				>
					{withCurrency(summaryLabel(graph, metric))}
				</p>
				{xp ? (
					<ToggleGroup
						aria-label="Show"
						onValueChange={(value) => {
							if (value[0] === "hours" || value[0] === "xp") {
								setWanted(value[0]);
							}
						}}
						size="sm"
						spacing={0}
						value={[metric]}
					>
						{(["hours", "xp"] as const).map((value) => (
							<ToggleGroupItem
								className="h-6 min-w-0 px-2 font-normal text-muted-foreground text-xs aria-pressed:text-foreground"
								key={value}
								value={value}
							>
								{value === "hours" ? "Hours" : "XP"}
							</ToggleGroupItem>
						))}
					</ToggleGroup>
				) : null}
			</div>
			<div
				className="-mx-1 overflow-x-auto px-1 py-1 [scrollbar-width:none]"
				onScroll={place}
				ref={scroller}
			>
				{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: the graph is one keyboard stop; arrows move the day, the tooltip and a live line read it */}
				<svg
					aria-describedby="activity-graph-total"
					aria-label={
						metric === "xp"
							? "XP earned per day. Arrow keys move day by day."
							: "Hours played per day. Arrow keys move day by day."
					}
					// As wide as the row above it, so it lines up with the title and
					// the switch at every width (titan#1555); never smaller than its
					// drawn size, so on a phone it scrolls instead of shrinking to
					// dots. The overflow shows, or the round corner of the focus ring
					// would cut the first and last blocks.
					className="block h-auto w-full overflow-visible rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-card"
					onBlur={() => setPicked(null)}
					// Keyboard focus opens on today, so the tooltip shows at once.
					onFocus={() =>
						setPicked((current) => current ?? graph.cells.length - 1)
					}
					onKeyDown={onKeyDown}
					onPointerDown={pick}
					onPointerLeave={(event) => {
						if (event.pointerType === "mouse") {
							setPicked(null);
						}
					}}
					// A finger keeps the day it went down on.
					onPointerMove={(event) => {
						if (event.pointerType !== "touch") {
							pick(event);
						}
					}}
					ref={grid}
					role="img"
					style={{ minWidth: WIDTH }}
					// biome-ignore lint/a11y/noNoninteractiveTabindex: see above
					tabIndex={0}
					viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
				>
					<g className="fill-muted-foreground text-[9px]">
						{months.map((month) => (
							<text
								key={`${month.label}-${month.week}`}
								x={month.week * STEP}
								y={9}
							>
								{month.label}
							</text>
						))}
					</g>
					<g strokeLinejoin="round" strokeWidth={2 * CORNER}>
						{SHADES.map(({ className, level }) =>
							paths[level] ? (
								<path className={className} d={paths[level]} key={level} />
							) : null
						)}
					</g>
					{cell ? (
						<rect
							{...cellSpot(cell)}
							className="fill-none stroke-[1.5] stroke-foreground"
							data-day={picked}
							height={BLOCK}
							rx={CORNER}
							width={BLOCK}
						/>
					) : null}
				</svg>
			</div>
			{cell ? (
				<div
					aria-hidden="true"
					className="pointer-events-none absolute top-0 left-0 z-10 w-max max-w-[calc(100%-1rem)] rounded-md bg-foreground px-2 py-1 text-background text-xs tabular-nums shadow-md"
					ref={tip}
				>
					{withCurrency(label)}
				</div>
			) : null}
			<p aria-live="polite" className="sr-only" role="status">
				{label}
			</p>
		</section>
	);
}
