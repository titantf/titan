// The numbers behind the Insights page's charts and its export (#924): plain
// functions over the server's rows, one per UTC day.
import { fullNumber } from "@hype/contracts/number-format";
import {
	type InsightTotal,
	POST_VIEWS_SINCE,
	PROFILE_VIEWS_SINCE,
	type ProfileInsightDayRow,
	type ProfileInsights,
} from "@hype/contracts/profile-insights";

import { deltaOf } from "@/components/admin/overview/format";
import { zoneOffset } from "@/lib/zone";

export type InsightMetricKey = keyof ProfileInsights["totals"];

const DAY_MS = 86_400_000;
/** More days than this are drawn as weeks, and more than two years as months. */
const DAYS_AS_DAYS = 92;
const DAYS_AS_WEEKS = 731;

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
const timeOf = (day: string) => Date.parse(`${day}T00:00:00Z`);

const NOTHING: Omit<ProfileInsightDayRow, "day"> = {
	comments: 0,
	followerViewers: 0,
	follows: 0,
	likes: 0,
	postViews: 0,
	profileViews: 0,
	quotes: 0,
	reposts: 0,
	shares: 0,
	unfollows: 0,
	viewers: 0,
};
const FIELDS = Object.keys(NOTHING) as (keyof typeof NOTHING)[];

/** Every day of the range, with zeros for the days the server left out. */
export function fillDays(
	data: Pick<ProfileInsights, "days" | "from" | "to">
): ProfileInsightDayRow[] {
	const known = new Map(data.days.map((row) => [row.day, row] as const));
	const rows: ProfileInsightDayRow[] = [];
	for (let time = timeOf(data.from); time <= timeOf(data.to); time += DAY_MS) {
		const day = isoDay(time);
		rows.push(known.get(day) ?? { ...NOTHING, day });
	}
	return rows;
}

export type InsightStep = "day" | "month" | "week";

/** How many days one point of the chart stands for. */
export function stepOf(days: number): InsightStep {
	if (days <= DAYS_AS_DAYS) {
		return "day";
	}
	return days <= DAYS_AS_WEEKS ? "week" : "month";
}

/** Days added up per week (counted from the first day) or calendar month. */
export function groupDays(
	rows: ProfileInsightDayRow[],
	step: InsightStep
): ProfileInsightDayRow[] {
	if (step === "day") {
		return rows;
	}
	const groups = new Map<string, ProfileInsightDayRow>();
	for (const [index, row] of rows.entries()) {
		const key =
			step === "month" ? row.day.slice(0, 7) : String(Math.floor(index / 7));
		const group = groups.get(key);
		if (group) {
			for (const field of FIELDS) {
				group[field] += row[field];
			}
		} else {
			groups.set(key, { ...row });
		}
	}
	return [...groups.values()];
}

/** The first day a number was counted; null: it always was. */
export const METRIC_SINCE: Record<InsightMetricKey, string | null> = {
	interactions: null,
	netFollowers: null,
	viewers: POST_VIEWS_SINCE,
	views: POST_VIEWS_SINCE,
};

/** Only the days on which it was counted: no zeros for the days before. */
export const countedDays = (
	rows: ProfileInsightDayRow[],
	since: string | null
): ProfileInsightDayRow[] =>
	since ? rows.filter((row) => row.day >= since) : rows;

export interface FollowerPoint {
	day: string;
	follows: number;
	total: number;
	unfollows: number;
}

/** Followers at the end of each day, worked back from how many there are now. */
export function followerLine(
	rows: ProfileInsightDayRow[],
	now: number
): FollowerPoint[] {
	let total = now;
	const points: FollowerPoint[] = [];
	for (const row of [...rows].reverse()) {
		points.push({
			day: row.day,
			follows: row.follows,
			total: Math.max(0, total),
			unfollows: row.unfollows,
		});
		total -= row.follows - row.unfollows;
	}
	return points.reverse();
}

/** UTC hours moved to the clock of someone `offset` minutes ahead of UTC. */
export function localHours(hours: number[], offset: number): number[] {
	const shift = Math.round(offset / 60);
	return hours.map((_, hour) => hours[(((hour - shift) % 24) + 24) % 24] ?? 0);
}

/** UTC hours moved to the clock of `zone`, as it is ahead of UTC at `now`. */
export const hoursIn = (
	zone: string,
	hours: number[],
	now = Date.now()
): number[] => localHours(hours, zoneOffset(now, zone));

export interface InsightChange {
	text: string;
	up: boolean | null;
}

const signed = (value: number) => `${value > 0 ? "+" : ""}${fullNumber(value)}`;

/** Against the range before: percent, or the plain difference without one. */
export function changeOf(
	metric: InsightMetricKey,
	total: InsightTotal
): InsightChange | null {
	if (total.previous === null) {
		return null;
	}
	const difference = total.value - total.previous;
	const up = difference === 0 ? null : difference > 0;
	const { percent, text } = deltaOf(total);
	// Net followers can fall below zero, where a percentage means nothing.
	return metric === "netFollowers" || percent === null
		? { text: signed(difference), up }
		: { text, up };
}

type Cell = number | string;

/** Views and follows are blank, not 0, on days they were not counted yet. */
const from = (row: ProfileInsightDayRow, since: string, value: number): Cell =>
	row.day >= since ? value : "";

const COLUMNS: [string, (row: ProfileInsightDayRow) => Cell][] = [
	["Day (UTC)", (row) => row.day],
	["Post views", (row) => from(row, POST_VIEWS_SINCE, row.postViews)],
	["Profile views", (row) => from(row, PROFILE_VIEWS_SINCE, row.profileViews)],
	["Viewers", (row) => from(row, POST_VIEWS_SINCE, row.viewers)],
	[
		"Viewers who follow",
		(row) => from(row, POST_VIEWS_SINCE, row.followerViewers),
	],
	["Likes", (row) => row.likes],
	["Comments", (row) => row.comments],
	["Reposts", (row) => row.reposts],
	["Quotes", (row) => row.quotes],
	["Shares", (row) => from(row, PROFILE_VIEWS_SINCE, row.shares)],
	["Follows", (row) => row.follows],
	["Unfollows", (row) => from(row, PROFILE_VIEWS_SINCE, row.unfollows)],
];

/** The range as a table for a spreadsheet, one row per day. */
export function insightsCsv(
	data: Pick<ProfileInsights, "days" | "from" | "to">
): string {
	const lines = [
		COLUMNS.map(([name]) => name).join(","),
		...fillDays(data).map((row) => COLUMNS.map(([, of]) => of(row)).join(",")),
	];
	return `${lines.join("\r\n")}\r\n`;
}
