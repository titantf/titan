/**
 * The maths of the profile activity graph (pure; unit-tested, no React): the
 * 53-week grid, the shade of each day, streaks and totals. Days are UTC days,
 * as the API sends them.
 */

import { dateDayNumber, playStreak } from "@hype/contracts/play-streak";

import type { ActivityDay, ProfileActivity } from "@/components/social/types";
import { formatNumber } from "@/lib/format";

export type Metric = "hours" | "xp";
export type Level = 0 | 1 | 2 | 3 | 4;

export const WEEKS = 53;
/** Sizes of the graph on the owner's own site: 11 px blocks, 3 px apart, 2 px corners. */
export const BLOCK = 11;
export const STEP = 14;
/** Room for the month names over the blocks. */
export const TOP = 15;
export const CORNER = 2;
const DAY_MS = 86_400_000;

export interface Cell {
	/** "YYYY-MM-DD" (UTC). */
	date: string;
	/** 0 = Sunday. The row of the cell. */
	day: number;
	level: Level;
	seconds: number;
	sessions: number;
	/** The value of the picked metric: seconds, or XP. */
	value: number;
	/** The column of the cell, 0 = oldest week. */
	week: number;
	xp: number;
}

export interface MonthLabel {
	label: string;
	week: number;
}

export interface Graph {
	/** Days with any play. */
	activeDays: number;
	/** The day with the highest value, if any day has one. */
	best: Cell | null;
	/** Every day of the window, oldest first. */
	cells: Cell[];
	/** The play streak today: a missed day takes one day off (#859). */
	currentStreak: number;
	/** The highest the streak reached in the year. */
	longestStreak: number;
	months: MonthLabel[];
	/** Sum of the picked metric over the window. */
	total: number;
}

const parse = (date: string) => Date.parse(`${date}T00:00:00Z`);
const format = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Hours played per day: any play, 1 h, 2 h, 4 h. The same for every player. */
const HOUR_STEPS = [1, 3600, 7200, 14_400];

/**
 * Shade thresholds, lowest first. Hours use fixed steps, so two profiles can
 * be compared. XP has no natural scale, so its steps are the quartiles of the
 * player's own active days.
 */
export function levelSteps(values: number[], metric: Metric): number[] {
	if (metric === "hours") {
		return HOUR_STEPS;
	}
	const active = values.filter((v) => v > 0).sort((a, b) => a - b);
	if (active.length === 0) {
		return [1, 2, 3, 4];
	}
	const at = (share: number) =>
		active[Math.min(active.length - 1, Math.floor(active.length * share))] ?? 1;
	return [1, at(0.25), at(0.5), at(0.75)];
}

export function levelOf(value: number, steps: number[]): Level {
	if (value <= 0) {
		return 0;
	}
	let level = 1;
	for (const step of steps.slice(1)) {
		if (value >= step && level < 4) {
			level += 1;
		}
	}
	return level as Level;
}

const MONTH = new Intl.DateTimeFormat("en-US", {
	month: "short",
	timeZone: "UTC",
});

/** A month name over the first week that starts in that month (not the cut-off first column). */
function monthLabels(cells: Cell[]): MonthLabel[] {
	const labels: MonthLabel[] = [];
	let last = -1;
	for (const cell of cells) {
		if (cell.day !== 0) {
			continue;
		}
		const month = new Date(parse(cell.date)).getUTCMonth();
		if (month !== last) {
			// Two labels closer than three weeks would overlap: keep the newer.
			if (labels.length > 0 && cell.week - (labels.at(-1)?.week ?? 0) < 3) {
				labels.pop();
			}
			labels.push({ label: MONTH.format(parse(cell.date)), week: cell.week });
			last = month;
		}
	}
	return labels;
}

/**
 * The play streak over the API's year (not the grid, which starts on a
 * Sunday), so it matches the fire on avatars: a missed day takes one day off
 * (@hype/contracts/play-streak, #859).
 */
function streaks(activity: ProfileActivity): {
	current: number;
	longest: number;
} {
	const from = dateDayNumber(activity.from);
	const played = activity.days
		.filter((day) => day.seconds > 0)
		.map((day) => dateDayNumber(day.date))
		.filter((day) => day >= from);
	const { best, current } = playStreak(played, dateDayNumber(activity.to));
	return { current, longest: best };
}

/**
 * The graph of a profile: 53 columns of weeks (Sunday on top, like GitHub),
 * the last column ending today. Days the API left out are empty cells.
 */
export function buildGraph(activity: ProfileActivity, metric: Metric): Graph {
	const end = parse(activity.to);
	const endDay = new Date(end).getUTCDay();
	const start = end - (endDay + (WEEKS - 1) * 7) * DAY_MS;
	const byDate = new Map<string, ActivityDay>(
		activity.days.map((day) => [day.date, day])
	);
	const raw: Omit<Cell, "level">[] = [];
	for (let time = start, index = 0; time <= end; time += DAY_MS, index += 1) {
		const date = format(time);
		const day = byDate.get(date);
		const seconds = day?.seconds ?? 0;
		const xp = day?.xp ?? 0;
		raw.push({
			date,
			day: index % 7,
			seconds,
			sessions: day?.sessions ?? 0,
			value: metric === "hours" ? seconds : xp,
			week: Math.floor(index / 7),
			xp,
		});
	}
	const steps = levelSteps(
		raw.map((cell) => cell.value),
		metric
	);
	const cells: Cell[] = raw.map((cell) => ({
		...cell,
		level: levelOf(cell.value, steps),
	}));
	let best: Cell | null = null;
	for (const cell of cells) {
		if (cell.value > 0 && cell.value > (best?.value ?? 0)) {
			best = cell;
		}
	}
	const { current, longest } = streaks(activity);
	return {
		activeDays: cells.filter((cell) => cell.seconds > 0).length,
		best,
		cells,
		currentStreak: current,
		longestStreak: longest,
		months: monthLabels(cells),
		total: cells.reduce((sum, cell) => sum + cell.value, 0),
	};
}

/** True when any day of the window carries XP (the XP view exists). */
export const hasXp = (activity: ProfileActivity) =>
	activity.days.some((day) => typeof day.xp === "number");

/** "3 h 20 min", "45 min", "12 h". Under a minute of play still reads "1 min". */
export function playLabel(seconds: number): string {
	if (seconds <= 0) {
		return "0 min";
	}
	const minutes = Math.max(1, Math.round(seconds / 60));
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	if (hours === 0) {
		return `${rest} min`;
	}
	return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** Whole hours for a year's total: "412 h", "1,204 h". */
export const hoursLabel = (seconds: number) =>
	`${formatNumber(Math.round(seconds / 3600))} h`;

const DAY_LABEL = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	weekday: "short",
	year: "numeric",
});

/** "Sat, Nov 14, 2026" */
export const dayLabel = (date: string) => DAY_LABEL.format(parse(date));

/** What one day says when it is picked. */
export function cellLabel(cell: Cell, metric: Metric): string {
	const day = dayLabel(cell.date);
	if (metric === "xp") {
		if (cell.xp === 0) {
			return `${day}: no XP`;
		}
		// XP can come without a game that day (an XP pack used on the site).
		const played =
			cell.seconds > 0 ? `, ${playLabel(cell.seconds)} played` : "";
		return `${day}: ${formatNumber(cell.xp)} XP${played}`;
	}
	if (cell.seconds === 0) {
		return `${day}: no play`;
	}
	const sessions = `${cell.sessions} ${cell.sessions === 1 ? "session" : "sessions"}`;
	return `${day}: ${playLabel(cell.seconds)}, ${sessions}`;
}

/** Where a day is drawn. */
export const cellSpot = ({ day, week }: Pick<Cell, "day" | "week">) => ({
	x: week * STEP,
	y: TOP + day * STEP,
});

/**
 * The days of each shade as one path, so a year is a handful of elements and
 * not 371 (#1459). A day is a square inside its corners: the line around it,
 * twice the corner wide with round joins, makes it the full rounded block.
 */
export function shadePaths(cells: Cell[]): Record<Level, string> {
	const side = BLOCK - 2 * CORNER;
	const paths: Record<Level, string> = { 0: "", 1: "", 2: "", 3: "", 4: "" };
	for (const cell of cells) {
		const { x, y } = cellSpot(cell);
		paths[cell.level] +=
			`M${x + CORNER} ${y + CORNER}h${side}v${side}h-${side}z`;
	}
	return paths;
}

/** The day drawn at a point of the graph; null between days and outside them. */
export function cellAt(x: number, y: number, count: number): number | null {
	const week = Math.floor(x / STEP);
	const day = Math.floor((y - TOP) / STEP);
	const spot = cellSpot({ day, week });
	const inside =
		week >= 0 &&
		day >= 0 &&
		day < 7 &&
		x - spot.x <= BLOCK &&
		y - spot.y <= BLOCK;
	const index = week * 7 + day;
	return inside && index < count ? index : null;
}

/** The cell reached from `index` with an arrow key (columns are weeks). */
export function moveCell(index: number, key: string, count: number): number {
	const steps: Record<string, number> = {
		ArrowDown: 1,
		ArrowLeft: -7,
		ArrowRight: 7,
		ArrowUp: -1,
	};
	const next = index + (steps[key] ?? 0);
	return next < 0 || next >= count ? index : next;
}

/**
 * The one short total over the graph, like "412 contributions in the last
 * year" on GitHub. The streak is the header's chip, not repeated here (#768).
 */
export function summaryLabel(graph: Graph, metric: Metric): string {
	if (graph.activeDays === 0 && graph.total === 0) {
		return "No games played in the last year";
	}
	if (metric === "xp") {
		return `${formatNumber(graph.total)} XP in the last year`;
	}
	const seconds = graph.cells.reduce((sum, cell) => sum + cell.seconds, 0);
	const played = seconds < 3600 ? playLabel(seconds) : hoursLabel(seconds);
	return `${played} played in the last year`;
}
