// Time-bucketed series of the statistics dashboard: game sessions/playtime
// (server connects/disconnects), chat messages and network player counts.
import type { SeriesPoint, StatisticsData } from "@hype/contracts/stats";
import {
	ChatMessageModel,
	SERVER_STAT_ALL,
	ServerConnectModel,
	ServerDisconnectModel,
	ServerStatModel,
} from "@hype/db";

import { inTurn } from "../../lib/in-turn";
import { STATS_TIME_ZONE, WINDOWS } from "./formulas";
import { aggregateSamples, DAY_MS } from "./samples";
import type { Aggregatable } from "./sources";

export type Bucket = "hour" | "day" | "weekday";

export const SECONDS_TO_HOURS = 3600;

const WEEKDAYS = [
	"",
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
	"Sunday",
];

function bucketKey(dateField: string, bucket: Bucket): unknown {
	const date = `$${dateField}`;
	switch (bucket) {
		case "hour":
			return {
				$dateToString: { date, format: "%H:00", timezone: STATS_TIME_ZONE },
			};
		case "day":
			return {
				$dateToString: { date, format: "%Y-%m-%d", timezone: STATS_TIME_ZONE },
			};
		default:
			return { $isoDayOfWeek: { date, timezone: STATS_TIME_ZONE } };
	}
}

const bucketLabel = (key: string, bucket: Bucket): string =>
	bucket === "weekday" ? (WEEKDAYS[Number(key)] ?? key) : key;

/** Filter for "`dateField` within the last `seconds`" (no filter for null = all time). */
export const since = (
	dateField: string,
	seconds: number | null
): Record<string, unknown> =>
	seconds === null
		? {}
		: { [dateField]: { $gt: new Date(Date.now() - seconds * 1000) } };

/** When the UTC day that runs now began. */
const today = (): number => Math.floor(Date.now() / DAY_MS) * DAY_MS;

/**
 * The whole UTC days of a window. The day that runs now is not one: the
 * statistics are made minutes after midnight, so its few minutes would end
 * every chart by day with a drop to almost nothing.
 */
const wholeDays = (seconds: number): { from: Date; to: Date } => ({
	from: new Date(today() - seconds * 1000),
	to: new Date(today()),
});

/** Filter for the window of a chart: whole days when it is by day. */
function inWindow(
	dateField: string,
	seconds: number | null,
	bucket: Bucket
): Record<string, unknown> {
	if (bucket !== "day" || seconds === null) {
		return since(dateField, seconds);
	}
	const { from, to } = wholeDays(seconds);
	return { [dateField]: { $gte: from, $lt: to } };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Group rows into time buckets (UTC days, hours and weekdays). */
export async function bucketed(
	model: Aggregatable,
	dateField: string,
	windowSeconds: number | null,
	bucket: Bucket,
	accumulators: Record<string, unknown>,
	match: Record<string, unknown> = {}
): Promise<SeriesPoint[]> {
	const rows = await model.aggregate<BucketRow>([
		{ $match: { ...match, ...inWindow(dateField, windowSeconds, bucket) } },
		{ $group: { _id: bucketKey(dateField, bucket), ...accumulators } },
		{ $sort: { _id: 1 } },
	]);
	return toPoints(rows, bucket);
}

type BucketRow = { _id: string | number } & Record<string, number>;

const toPoint = (
	key: string,
	values: Record<string, number>,
	bucket: Bucket
): SeriesPoint => ({
	key,
	label: bucketLabel(key, bucket),
	values: Object.fromEntries(
		Object.entries(values).map(([k, v]) => [k, round2(Number(v))])
	),
});

const toPoints = (rows: BucketRow[], bucket: Bucket): SeriesPoint[] =>
	rows.map(({ _id, ...values }) => toPoint(String(_id), values, bucket));

/** Rows that are already read, in time buckets: `bucketed` without a query. */
function fold<T>(
	rows: readonly T[],
	bucket: Bucket,
	keyOf: (row: T) => string,
	valuesOf: (same: readonly T[]) => Record<string, number>
): SeriesPoint[] {
	return [...Map.groupBy(rows, keyOf)]
		.sort(([a], [b]) => (a < b ? -1 : 1))
		.map(([key, same]) => toPoint(key, valuesOf(same), bucket));
}

const total = <T>(rows: readonly T[], pick: (row: T) => number): number =>
	rows.reduce((sum, row) => sum + pick(row), 0);

const hourKey = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

/**
 * Rows created in the window by hour and by weekday, from one read. The filter
 * on `createdAt` also stands there for all time: with it the count comes from
 * the index alone, without it from every row of the collection (#2174).
 */
async function counted(
	model: Aggregatable,
	name: string,
	windowSeconds: number | null
): Promise<{ byHour: SeriesPoint[]; byWeekday: SeriesPoint[] }> {
	const date = { date: "$createdAt", timezone: STATS_TIME_ZONE };
	const rows = await model.aggregate<{
		_id: { hour: number; weekday: number };
		n: number;
	}>([
		{
			$match:
				windowSeconds === null
					? { createdAt: { $gt: new Date(0) } }
					: since("createdAt", windowSeconds),
		},
		{
			$group: {
				_id: { hour: { $hour: date }, weekday: { $isoDayOfWeek: date } },
				n: { $sum: 1 },
			},
		},
	]);
	const values = (same: readonly (typeof rows)[number][]) => ({
		[name]: total(same, (r) => r.n),
	});
	return {
		byHour: fold(rows, "hour", (r) => hourKey(r._id.hour), values),
		byWeekday: fold(rows, "weekday", (r) => String(r._id.weekday), values),
	};
}

/**
 * Player samples (raw and hourly rollups, ./samples.ts) in time buckets:
 * `accumulators` group the rollup fields, `finish` derives the values
 * (e.g. averages as sum / n).
 */
async function sampleBuckets(
	windowSeconds: number,
	bucket: Bucket,
	accumulators: Record<string, unknown>,
	finish: Record<string, unknown>
): Promise<SeriesPoint[]> {
	const span =
		bucket === "day"
			? wholeDays(windowSeconds)
			: { from: new Date(Date.now() - windowSeconds * 1000 + 1) };
	const rows = await aggregateSamples<BucketRow>({ ...span, ip: ALL_ROWS.ip }, [
		{ $group: { _id: bucketKey("date", bucket), ...accumulators } },
		{ $project: finish },
		{ $sort: { _id: 1 } },
	]);
	return toPoints(rows, bucket);
}

/** Merge several series on `key` (e.g. sessions from connect + playtime from disconnect). */
export function mergeSeries(...series: SeriesPoint[][]): SeriesPoint[] {
	const byKey = new Map<string, SeriesPoint>();
	for (const list of series) {
		for (const p of list) {
			const existing = byKey.get(p.key);
			if (existing) {
				Object.assign(existing.values, p.values);
			} else {
				byKey.set(p.key, { ...p, values: { ...p.values } });
			}
		}
	}
	return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** The days of the chart of a week. */
const CHART_DAYS = 7;

/** Every bar a chart has, in order: its last whole days, hours or weekdays. */
const BARS: Record<Bucket, () => string[]> = {
	day: () =>
		Array.from({ length: CHART_DAYS }, (_, i) =>
			new Date(today() - (CHART_DAYS - i) * DAY_MS).toISOString().slice(0, 10)
		),
	hour: () => Array.from({ length: 24 }, (_, hour) => hourKey(hour)),
	weekday: () => Array.from({ length: 7 }, (_, i) => String(i + 1)),
};

/**
 * The counts with a 0 where nothing happened: a chart that leaves an hour out
 * puts the next one in its place (#6473). No counts at all stays an empty
 * list, and the page says so.
 */
function everyBar(points: SeriesPoint[], bucket: Bucket): SeriesPoint[] {
	if (points.length === 0) {
		return points;
	}
	const none = Object.fromEntries(
		points.flatMap(({ values }) => Object.keys(values).map((name) => [name, 0]))
	);
	const empty = BARS[bucket]().map((key) => toPoint(key, none, bucket));
	return mergeSeries(empty, points);
}

/* ------------------------------ games / chat ------------------------------ */

/** Sessions (connect rows) and playtime (disconnect session time) by bucket. */
export async function games(): Promise<NonNullable<StatisticsData["games"]>> {
	const sessions = (w: number | null, b: Bucket) =>
		bucketed(ServerConnectModel, "createdAt", w, b, { sessions: { $sum: 1 } });
	const playtime = (w: number | null, b: Bucket) =>
		bucketed(ServerDisconnectModel, "createdAt", w, b, {
			playtimeHours: { $sum: { $divide: ["$sessionTime", SECONDS_TO_HOURS] } },
		});
	const [h24, h1w, d1w, p1w, month, p1m, all, pAll] = await inTurn([
		() => sessions(WINDOWS["24h"], "hour"),
		() => sessions(WINDOWS["1w"], "hour"),
		() => sessions(WINDOWS["1w"], "day"),
		() => playtime(WINDOWS["1w"], "day"),
		() => counted(ServerConnectModel, "sessions", WINDOWS["1M"]),
		() => playtime(WINDOWS["1M"], "weekday"),
		() => counted(ServerConnectModel, "sessions", null),
		() => playtime(null, "weekday"),
	]);
	return {
		"1M": {
			byHour: everyBar(month.byHour, "hour"),
			byWeekday: everyBar(mergeSeries(month.byWeekday, p1m), "weekday"),
		},
		"1w": {
			byDay: everyBar(mergeSeries(d1w, p1w), "day"),
			byHour: everyBar(h1w, "hour"),
		},
		"24h": { byHour: everyBar(h24, "hour") },
		all: {
			byHour: everyBar(all.byHour, "hour"),
			byWeekday: everyBar(mergeSeries(all.byWeekday, pAll), "weekday"),
		},
	};
}

export async function chat(): Promise<NonNullable<StatisticsData["chat"]>> {
	const count = (w: number | null, b: Bucket) =>
		bucketed(ChatMessageModel, "createdAt", w, b, { messages: { $sum: 1 } });
	const [h24, h1w, d1w, month, all] = await inTurn([
		() => count(WINDOWS["24h"], "hour"),
		() => count(WINDOWS["1w"], "hour"),
		() => count(WINDOWS["1w"], "day"),
		() => counted(ChatMessageModel, "messages", WINDOWS["1M"]),
		() => counted(ChatMessageModel, "messages", null),
	]);
	const full = ({ byHour, byWeekday }: typeof all) => ({
		byHour: everyBar(byHour, "hour"),
		byWeekday: everyBar(byWeekday, "weekday"),
	});
	return {
		"1M": full(month),
		"1w": { byDay: everyBar(d1w, "day"), byHour: everyBar(h1w, "hour") },
		"24h": { byHour: everyBar(h24, "hour") },
		all: full(all),
	};
}

/* --------------------------------- players -------------------------------- */

const PLAYER_COUNT_WINDOWS = {
	"1M": { buckets: ["hour", "weekday"], seconds: WINDOWS["1M"] },
	"1w": { buckets: ["hour", "day"], seconds: WINDOWS["1w"] },
	"24h": { buckets: ["hour"], seconds: WINDOWS["24h"] },
} as const satisfies Record<
	string,
	{ buckets: readonly Bucket[]; seconds: number }
>;
/** Longer than the raw samples are kept: these come from whole hours. */
const LONG_WINDOWS = {
	"1y": WINDOWS["1y-server"],
	"3M": WINDOWS["3M"],
	"6M": WINDOWS["6M"],
} as const;

const BUCKET_NAMES: Record<Bucket, string> = {
	day: "byDay",
	hour: "byHour",
	weekday: "byWeekday",
};

/** The network-wide `server_stat` rows (legacy wrote 'all', older rows 'All'). */
const ALL_ROWS = { ip: { $in: [SERVER_STAT_ALL, "All", "ALL"] } };
const HUMANS = { $subtract: ["$players", "$bots"] };
/** Average bots and humans per sample: sums and counts of both tiers. */
const SAMPLE_SUMS = {
	b: { $sum: "$botsSum" },
	h: { $sum: "$humansSum" },
	n: { $sum: "$n" },
};
const SAMPLE_AVERAGES = {
	bots: { $divide: ["$b", "$n"] },
	players: { $divide: ["$h", "$n"] },
};

interface SampleHour {
	_id: Date;
	b: number;
	botsMax: number;
	h: number;
	humansMax: number;
	n: number;
}

/**
 * Every hour of the network's samples, from one read: the daily peaks and the
 * long windows add these up instead of reading the same rollups again for each
 * window and bucket (#2174).
 */
const sampleHours = (): Promise<SampleHour[]> =>
	aggregateSamples<SampleHour>({ ip: ALL_ROWS.ip }, [
		{
			$group: {
				_id: { $dateTrunc: { date: "$date", unit: "hour" } },
				...SAMPLE_SUMS,
				botsMax: { $max: "$botsMax" },
				humansMax: { $max: "$humansMax" },
			},
		},
	]);

const HOUR_KEYS: Record<Bucket, (hour: SampleHour) => string> = {
	day: ({ _id }) => _id.toISOString().slice(0, 10),
	hour: ({ _id }) => hourKey(_id.getUTCHours()),
	weekday: ({ _id }) => String(_id.getUTCDay() || 7),
};

const averages = (same: readonly SampleHour[]) => {
	const samples = total(same, ({ n }) => n);
	return {
		bots: total(same, ({ b }) => b) / samples,
		players: total(same, ({ h }) => h) / samples,
	};
};

const peaks = (same: readonly SampleHour[]) => ({
	bots: Math.max(...same.map(({ botsMax }) => botsMax)),
	players: Math.max(...same.map(({ humansMax }) => humansMax)),
});

/** Network-wide player counts from the `server_stat` "all" rows (players exclude bots). */
export async function players(): Promise<
	NonNullable<StatisticsData["players"]>
> {
	const hours = await sampleHours();
	const midnight = today();
	const daily = fold(
		hours.filter(({ _id }) => _id.getTime() < midnight),
		"day",
		HOUR_KEYS.day,
		peaks
	);
	const last24hRaw = await ServerStatModel.aggregate<{
		bots: number;
		d: Date;
		players: number;
	}>([
		{ $match: { ...ALL_ROWS, ...since("date", WINDOWS["24h"]) } },
		{ $project: { bots: "$bots", d: "$date", players: HUMANS } },
		{ $sort: { d: 1 } },
	]);
	const last24h = last24hRaw.map((r) => ({
		key: r.d.toISOString(),
		label: r.d.toISOString(),
		values: { bots: r.bots, players: r.players },
	}));
	const windows: Record<string, Record<string, SeriesPoint[]>> = {};
	for (const [name, seconds] of Object.entries(LONG_WINDOWS)) {
		const from = Date.now() - seconds * 1000;
		const inside = hours.filter(({ _id }) => _id.getTime() > from);
		windows[name] = {
			byHour: fold(inside, "hour", HOUR_KEYS.hour, averages),
			byWeekday: fold(inside, "weekday", HOUR_KEYS.weekday, averages),
		};
	}
	await Promise.all(
		Object.entries(PLAYER_COUNT_WINDOWS).map(async ([name, cfg]) => {
			const entries = await Promise.all(
				cfg.buckets.map(
					async (b) =>
						[
							BUCKET_NAMES[b],
							// Legacy took an arbitrary row per bucket; use the average.
							await sampleBuckets(cfg.seconds, b, SAMPLE_SUMS, SAMPLE_AVERAGES),
						] as const
				)
			);
			windows[name] = Object.fromEntries(entries);
		})
	);
	return { daily, last24h, windows };
}
