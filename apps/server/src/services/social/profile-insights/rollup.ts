// The nightly daily totals of profile insights (#924). Each finished UTC day
// is added up once for every player and kept; the rows of readers it is made
// of are deleted after 30 days. Running a day again writes the same totals.
import {
	PostInsightModel,
	ProfileInsightCursorModel,
	ProfileInsightDayModel,
} from "@hype/db";

import { utcDay } from "../reader";
import { type DayTotals, dayTotals } from "./day-totals";

const DAY_MS = 86_400_000;
const CURSOR = "rollup";
/** Rows per write. */
const BATCH = 1000;

/** The day `by` days after `day`. */
export const shiftDay = (day: string, by: number): string =>
	utcDay(new Date(Date.parse(`${day}T00:00:00Z`) + by * DAY_MS));

/** The last day with stored totals; null before the first night. */
export async function lastTotalsDay(): Promise<string | null> {
	const row = await ProfileInsightCursorModel.findById(CURSOR, "day").lean<{
		day: string;
	}>();
	return row?.day ?? null;
}

const counts = (map: Map<string, number>) =>
	[...map].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n);

const stored = (totals: DayTotals) => ({
	countries: counts(totals.countries),
	followerViewers: totals.followerViewers,
	hours: totals.hours,
	links: counts(totals.links),
	postViews: totals.postViews,
	profileViews: totals.profileViews,
	sources: counts(totals.sources),
	viewers: totals.viewers,
});

async function storeDay(day: string): Promise<number> {
	const rows = await dayTotals({ from: day, to: day });
	for (let i = 0; i < rows.length; i += BATCH) {
		// biome-ignore lint/performance/noAwaitInLoops: one batch at a time, so the nightly job stays light on the database
		await ProfileInsightDayModel.bulkWrite(
			rows.slice(i, i + BATCH).map((row) => ({
				updateOne: {
					filter: { day, userId: row.userId },
					update: { $set: stored(row.totals) },
					upsert: true,
				},
			})),
			{ ordered: false }
		);
	}
	return rows.length;
}

/** The first day to add up: the one after the last, or the first ever. */
async function firstDay(): Promise<string | null> {
	const last = await lastTotalsDay();
	if (last) {
		return shiftDay(last, 1);
	}
	const oldest = await PostInsightModel.findOne({ kind: "view" }, "day")
		.sort("day")
		.lean<{ day: string }>();
	return oldest?.day ?? null;
}

/** Adds up every finished day that has no totals yet, oldest first. */
export async function rollUpProfileInsights(
	now = new Date(),
	signal?: AbortSignal
): Promise<{ days: number; rows: number }> {
	const yesterday = shiftDay(utcDay(now), -1);
	const result = { days: 0, rows: 0 };
	let day = (await firstDay()) ?? yesterday;
	while (day <= yesterday && !signal?.aborted) {
		// biome-ignore lint/performance/noAwaitInLoops: oldest day first; the cursor moves on only after a day is stored
		result.rows += await storeDay(day);
		result.days += 1;
		await ProfileInsightCursorModel.updateOne(
			{ _id: CURSOR },
			{ $set: { day, updatedAt: new Date() } },
			{ upsert: true }
		);
		day = shiftDay(day, 1);
	}
	return result;
}
