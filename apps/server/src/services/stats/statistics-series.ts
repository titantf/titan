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

import { STATS_TIME_ZONE, WINDOWS } from "./formulas";
import { aggregateSamples } from "./samples";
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
		{ $match: { ...match, ...since(dateField, windowSeconds) } },
		{ $group: { _id: bucketKey(dateField, bucket), ...accumulators } },
		{ $sort: { _id: 1 } },
	]);
	return toPoints(rows, bucket);
}

type BucketRow = { _id: string | number } & Record<string, number>;

const toPoints = (rows: BucketRow[], bucket: Bucket): SeriesPoint[] =>
	rows.map(({ _id, ...values }) => ({
		key: String(_id),
		label: bucketLabel(String(_id), bucket),
		values: Object.fromEntries(
			Object.entries(values).map(([k, v]) => [k, round2(Number(v))])
		),
	}));

/**
 * Player samples (raw and hourly rollups, ./samples.ts) in time buckets:
 * `accumulators` group the rollup fields, `finish` derives the values
 * (e.g. averages as sum / n).
 */
async function sampleBuckets(
	windowSeconds: number | null,
	bucket: Bucket,
	accumulators: Record<string, unknown>,
	finish?: Record<string, unknown>
): Promise<SeriesPoint[]> {
	const from =
		windowSeconds === null
			? undefined
			: new Date(Date.now() - windowSeconds * 1000 + 1);
	const rows = await aggregateSamples<BucketRow>({ from, ip: ALL_ROWS.ip }, [
		{ $group: { _id: bucketKey("date", bucket), ...accumulators } },
		...(finish ? [{ $project: finish }] : []),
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

/* ------------------------------ games / chat ------------------------------ */

/** Sessions (connect rows) and playtime (disconnect session time) by bucket. */
export async function games(): Promise<NonNullable<StatisticsData["games"]>> {
	const sessions = (w: number | null, b: Bucket) =>
		bucketed(ServerConnectModel, "createdAt", w, b, { sessions: { $sum: 1 } });
	const playtime = (w: number | null, b: Bucket) =>
		bucketed(ServerDisconnectModel, "createdAt", w, b, {
			playtimeHours: { $sum: { $divide: ["$sessionTime", SECONDS_TO_HOURS] } },
		});
	const [h24, h1w, d1w, p1w, h1m, wd1m, p1m, hAll, wdAll, pAll] =
		await Promise.all([
			sessions(WINDOWS["24h"], "hour"),
			sessions(WINDOWS["1w"], "hour"),
			sessions(WINDOWS["1w"], "day"),
			playtime(WINDOWS["1w"], "day"),
			sessions(WINDOWS["1M"], "hour"),
			sessions(WINDOWS["1M"], "weekday"),
			playtime(WINDOWS["1M"], "weekday"),
			sessions(null, "hour"),
			sessions(null, "weekday"),
			playtime(null, "weekday"),
		]);
	return {
		"1M": { byHour: h1m, byWeekday: mergeSeries(wd1m, p1m) },
		"1w": { byDay: mergeSeries(d1w, p1w), byHour: h1w },
		"24h": { byHour: h24 },
		all: { byHour: hAll, byWeekday: mergeSeries(wdAll, pAll) },
	};
}

export async function chat(): Promise<NonNullable<StatisticsData["chat"]>> {
	const count = (w: number | null, b: Bucket) =>
		bucketed(ChatMessageModel, "createdAt", w, b, { messages: { $sum: 1 } });
	const [h24, h1w, d1w, h1m, wd1m, hAll, wdAll] = await Promise.all([
		count(WINDOWS["24h"], "hour"),
		count(WINDOWS["1w"], "hour"),
		count(WINDOWS["1w"], "day"),
		count(WINDOWS["1M"], "hour"),
		count(WINDOWS["1M"], "weekday"),
		count(null, "hour"),
		count(null, "weekday"),
	]);
	return {
		"1M": { byHour: h1m, byWeekday: wd1m },
		"1w": { byDay: d1w, byHour: h1w },
		"24h": { byHour: h24 },
		all: { byHour: hAll, byWeekday: wdAll },
	};
}

/* --------------------------------- players -------------------------------- */

const PLAYER_COUNT_WINDOWS = {
	"1M": { buckets: ["hour", "weekday"], seconds: WINDOWS["1M"] },
	"1w": { buckets: ["hour", "day"], seconds: WINDOWS["1w"] },
	"1y": { buckets: ["hour", "weekday"], seconds: WINDOWS["1y-server"] },
	"3M": { buckets: ["hour", "weekday"], seconds: WINDOWS["3M"] },
	"6M": { buckets: ["hour", "weekday"], seconds: WINDOWS["6M"] },
	"24h": { buckets: ["hour"], seconds: WINDOWS["24h"] },
} as const satisfies Record<
	string,
	{ buckets: readonly Bucket[]; seconds: number }
>;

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

/** Network-wide player counts from the `server_stat` "all" rows (players exclude bots). */
export async function players(): Promise<
	NonNullable<StatisticsData["players"]>
> {
	const daily = await sampleBuckets(null, "day", {
		bots: { $max: "$botsMax" },
		players: { $max: "$humansMax" },
	});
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
