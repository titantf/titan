"use client";

// The open wave as a timeline (#1618): a row for every squad with when it
// comes, in what groups and what it waits for, and below it the robots alive
// and the credits. A tap on a row opens that squad.

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import { type ReactNode, useId, useMemo } from "react";
import { InfoTip } from "@/components/mvm/options/tip";
import { useStoredValue } from "@/hooks/use-stored-value";
import type { Wave, WaveSpawn } from "@/lib/mvm/mission";
import { facesOf } from "@/lib/mvm/squad";
import {
	clock,
	GIANT_SECONDS,
	type Lane,
	MOST_ROBOTS,
	ROBOT_SECONDS,
	TEAM_DAMAGE,
	type WaveTimeline as Timeline,
	type TimelineRow,
	type TimelineStep,
	ticksOf,
	waveTimeline,
} from "@/lib/mvm/wave-timeline";
import { useMissionScene } from "./mission-scene";
import { OptionIcon } from "./options/look";
import { RobotIcon } from "./robot-face";
import { useSquadTitle } from "./squad-card";
import { TOUCH_ROW } from "./touch";

const HIDDEN = "titan:mission-maker:timeline-hidden";
const MAX_ICONS = 3;
/** Marks closer than this share of the wave would run into each other. */
const MARK_GAP = 0.015;

const ABOUT = `Worked out from the numbers of each squad. A time with "about" depends on how fast players kill, so it is an estimate: ${ROBOT_SECONDS} seconds for a robot, ${GIANT_SECONDS} for a giant, and ${TEAM_DAMAGE} damage a second on a tank.`;

const LANES: Readonly<
	Record<Lane, { band: string; group: string; mark: string; title: string }>
> = {
	squad: {
		band: "bg-brand/30",
		group: "players",
		mark: "border-brand",
		title: "Squads",
	},
	support: {
		band: "bg-indigo-500/25",
		group: "endless",
		mark: "border-indigo-500",
		title: "Support",
	},
	tank: {
		band: "bg-amber-500/25",
		group: "tank",
		mark: "border-amber-500",
		title: "Tanks",
	},
};
const LANE_ORDER = ["squad", "tank", "support"] as const satisfies Lane[];

const NEVER: Readonly<Record<NonNullable<TimelineRow["never"]>, string>> = {
	late: "The wave is won before it comes",
	numbers: "Never comes: check its robots and numbers",
	wait: "Never comes: what it waits for never ends",
};

const share = (at: number, length: number): string =>
	`${(100 * at) / Math.max(1, length)}%`;

const timeOf = (at: number, sure: boolean): string =>
	sure ? clock(at) : `about ${clock(at)}`;

function rowTime({ end, groups, never }: TimelineRow): string {
	const [first] = groups;
	return first
		? `${timeOf(first.at, first.sure)} to about ${clock(end)}`
		: NEVER[never ?? "numbers"];
}

/** What it waits for, in words. */
function rowWait({ first, waits }: TimelineRow): string {
	if (waits.length === 0) {
		return "";
	}
	const parts = waits.map(({ after, name }) =>
		after === "dead" ? `“${name}” is dead` : `“${name}” has come`
	);
	const wait = first > 0 ? `, then ${first} s` : "";
	return `Once ${parts.join(" and ")}${wait}`;
}

/** The groups that have room for a mark of their own. */
function marksOf({ groups }: TimelineRow, length: number) {
	const marks: TimelineRow["groups"][number][] = [];
	for (const group of groups) {
		const last = marks.at(-1);
		if (!last || group.at - last.at > length * MARK_GAP) {
			marks.push(group);
		}
	}
	return marks;
}

function Bar({ length, row }: { length: number; row: TimelineRow }) {
	const { band, mark } = LANES[row.lane];
	const [first] = row.groups;
	return (
		<span
			aria-hidden
			className="relative block h-4 w-full rounded-full bg-tint-strong"
		>
			{first ? (
				<span
					className={cn("absolute inset-y-0 min-w-1.5 rounded-full", band)}
					style={{
						left: share(first.at, length),
						width: share(row.end - first.at, length),
					}}
				/>
			) : null}
			{marksOf(row, length).map(({ at, sure }) => (
				<span
					className={cn(
						"absolute inset-y-0.5 border-l-3",
						mark,
						!sure && "border-dotted"
					)}
					key={at}
					style={{ left: share(at, length) }}
				/>
			))}
		</span>
	);
}

function Row({
	length,
	onOpen,
	open,
	row,
	spawn,
	wave,
}: {
	length: number;
	onOpen: (spawnId: string) => void;
	open: boolean;
	row: TimelineRow;
	spawn: WaveSpawn;
	wave: Wave;
}) {
	const { templates } = useMissionScene();
	const title = useSquadTitle(wave, spawn);
	const faces = facesOf(spawn.spawner, templates)
		.slice(0, MAX_ICONS)
		.map((face, place) => ({ face, key: `${place}:${face.look}` }));
	const wait = rowWait(row);
	return (
		<button
			aria-haspopup="dialog"
			className={cn(
				"grid min-h-11 w-full min-w-0 gap-1.5 rounded-lg p-2 text-left text-sm transition-colors hover:bg-tint focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring",
				open && "bg-tint"
			)}
			onClick={() => onOpen(row.id)}
			type="button"
		>
			<span className="flex min-w-0 items-center gap-2">
				<span className="flex shrink-0 gap-0.5">
					{faces.map(({ face, key }) => (
						<RobotIcon face={face} key={key} size="sm" />
					))}
				</span>
				<span className="min-w-0 flex-1">
					<span className="flex min-w-0 gap-1.5 font-medium">
						<span className="truncate">{title}</span>
						<span className="shrink-0 text-muted-foreground tabular-nums">
							{row.count === null ? "no limit" : `× ${row.count}`}
						</span>
					</span>
					<span
						className={cn(
							"block text-xs tabular-nums",
							row.never ? "text-destructive" : "text-muted-foreground"
						)}
					>
						{rowTime(row)}
						{wait ? <span className="block">{wait}</span> : null}
					</span>
				</span>
			</span>
			<Bar length={length} row={row} />
		</button>
	);
}

/** The clock along the top, on the same scale as the bars. */
function Axis({ length }: { length: number }) {
	return (
		<div aria-hidden className="px-2">
			<div className="relative h-4 text-muted-foreground text-xs tabular-nums leading-none">
				{ticksOf(length).map((at) => (
					<span
						className={cn("absolute", at > 0 && "-translate-x-1/2")}
						key={at}
						style={{ left: share(at, length) }}
					>
						{clock(at)}
					</span>
				))}
			</div>
		</div>
	);
}

/** A number that steps up and down over the wave, drawn to fill its box. */
function StepChart({
	children,
	className,
	length,
	steps,
	height,
}: {
	children: ReactNode;
	className: string;
	length: number;
	steps: readonly TimelineStep[];
	height: (step: TimelineStep) => number;
}) {
	const most = Math.max(1, ...steps.map(height));
	const line = steps
		.map((step) => `H${step.at} V${most - height(step)}`)
		.join(" ");
	const width = Math.max(1, length);
	return (
		<figure className="m-0 grid min-w-0 gap-1.5 px-2">
			<figcaption className="flex flex-wrap items-center gap-2 text-sm">
				{children}
			</figcaption>
			<svg
				aria-hidden
				className={cn("h-10 w-full overflow-visible", className)}
				preserveAspectRatio="none"
				viewBox={`0 0 ${width} ${most}`}
			>
				<path
					className="fill-current opacity-20"
					d={`M0 ${most} ${line} H${width} V${most} Z`}
				/>
				<path
					className="fill-none stroke-current"
					d={`M0 ${most} ${line} H${width}`}
					strokeWidth={2}
					vectorEffect="non-scaling-stroke"
				/>
			</svg>
		</figure>
	);
}

/** How long the wave is, or why nobody can say. */
function lengthText({ ends, length }: Timeline): string {
	if (ends === "won") {
		return `about ${clock(length)}`;
	}
	return ends === "support"
		? "only support, so nothing to win"
		: "cannot be won yet";
}

function Lanes({
	onOpen,
	openId,
	timeline,
	wave,
}: {
	onOpen: (spawnId: string) => void;
	openId: string | null;
	timeline: Timeline;
	wave: Wave;
}) {
	return LANE_ORDER.map((lane) => {
		const rows = timeline.rows.filter((row) => row.lane === lane);
		const { group, title } = LANES[lane];
		return rows.length > 0 ? (
			<div className="grid min-w-0 gap-1" key={lane}>
				<h3 className="flex items-center gap-2 px-2 font-medium text-muted-foreground text-xs">
					<OptionIcon group={group} />
					{title}
				</h3>
				<ul className="grid min-w-0 gap-1">
					{rows.map((row) => {
						const spawn = wave.spawns[row.index];
						return spawn ? (
							<li className="min-w-0" key={row.id}>
								<Row
									length={timeline.length}
									onOpen={onOpen}
									open={openId === row.id}
									row={row}
									spawn={spawn}
									wave={wave}
								/>
							</li>
						) : null;
					})}
				</ul>
			</div>
		) : null;
	});
}

export function WaveTimeline({
	onOpen,
	openId,
	wave,
}: {
	onOpen: (spawnId: string) => void;
	openId: string | null;
	wave: Wave;
}) {
	const { templates } = useMissionScene();
	const [hidden, setHidden] = useStoredValue(HIDDEN);
	const bodyId = useId();
	const timeline = useMemo(
		() => waveTimeline(wave, templates),
		[templates, wave]
	);
	if (wave.spawns.length === 0) {
		return null;
	}
	const shown = hidden === null;
	const { length, peak, steps } = timeline;
	return (
		<section
			aria-label="Timeline"
			className="grid min-w-0 gap-3 rounded-xl bg-muted/50 p-2"
			data-wave-timeline=""
		>
			<div className="flex flex-wrap items-center gap-x-2">
				<Button
					aria-controls={bodyId}
					aria-expanded={shown}
					className={TOUCH_ROW}
					onClick={() => setHidden(shown ? "1" : null)}
					variant="ghost"
				>
					<ChevronDownIcon
						className={cn("transition-transform", shown && "rotate-180")}
						data-icon="inline-start"
					/>
					Timeline
				</Button>
				<span className="text-muted-foreground text-sm tabular-nums">
					{lengthText(timeline)}
				</span>
				<InfoTip label="the timeline" text={ABOUT} />
			</div>
			<div className="grid min-w-0 gap-4" hidden={!shown} id={bodyId}>
				{length > 0 ? <Axis length={length} /> : null}
				<Lanes
					onOpen={onOpen}
					openId={openId}
					timeline={timeline}
					wave={wave}
				/>
				<StepChart
					className="text-teal-600 dark:text-teal-400"
					height={({ alive }) => alive}
					length={length}
					steps={steps}
				>
					<OptionIcon group="players" />
					Robots alive
					<span className="text-muted-foreground tabular-nums">
						up to about {peak}, the game has room for {MOST_ROBOTS}
					</span>
				</StepChart>
				<StepChart
					className="text-lime-600 dark:text-lime-400"
					height={({ credits }) => credits}
					length={length}
					steps={steps}
				>
					<OptionIcon group="money" />
					Credits
					<span className="text-muted-foreground tabular-nums">
						{Math.round(timeline.credits)} by the end
					</span>
				</StepChart>
				<p className="px-2 text-muted-foreground text-xs">
					A solid mark is a set time. A dotted mark is an estimate that depends
					on kills.
				</p>
			</div>
		</section>
	);
}
