/**
 * The maths of the profile activity graph (pure; unit-tested, no React): the
 * 53-week grid, the shade of each day, streaks and totals. Days are UTC days,
 * as the API sends them.
 */
import { formatNumber } from "@/lib/format";

import type { ActivityDay, ProfileActivity } from "../types";

export type Metric = "hours" | "xp";
export type Level = 0 | 1 | 2 | 3 | 4;

export const WEEKS = 53;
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
	/** Days in a row ending today (or yesterday, if today is still empty). */
	currentStreak: number;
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

function streaks(cells: Cell[]): { current: number; longest: number } {
	let longest = 0;
	let run = 0;
	for (const cell of cells) {
		run = cell.seconds > 0 ? run + 1 : 0;
		longest = Math.max(longest, run);
	}
	// Today may still be empty: the streak then ends yesterday.
	let end = cells.length - 1;
	if (end >= 0 && (cells[end]?.seconds ?? 0) === 0) {
		end -= 1;
	}
	let current = 0;
	while (end >= 0 && (cells[end]?.seconds ?? 0) > 0) {
		current += 1;
		end -= 1;
	}
	return { current, longest };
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
	const { current, longest } = streaks(cells);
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
 * The one line under the graph when no day is picked: the year in a sentence,
 * like "412 contributions in 2026" on a contribution graph.
 */
export function summaryLabel(graph: Graph, metric: Metric): string {
	if (graph.activeDays === 0 && graph.total === 0) {
		return "No games played in the last 12 months.";
	}
	if (metric === "xp") {
		return `${formatNumber(graph.total)} XP earned in the last 12 months.`;
	}
	const seconds = graph.cells.reduce((sum, cell) => sum + cell.seconds, 0);
	const played = seconds < 3600 ? playLabel(seconds) : hoursLabel(seconds);
	const days = `${formatNumber(graph.activeDays)} ${graph.activeDays === 1 ? "day" : "days"}`;
	const streak =
		graph.longestStreak > 1
			? ` Longest streak: ${graph.longestStreak} days.`
			: "";
	return `${played} played on ${days} in the last 12 months.${streak}`;
}
