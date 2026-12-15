// Player-count charts (legacy load_server_stats.php). `server_stat` gets one
// sample per server every few minutes forever, so the all-time chart reads
// per-day peaks from the `server_stat_daily` rollup: completed UTC days are
// rolled up incrementally on read, and only today's samples are scanned raw.
// Days older than the raw keep period come from the hourly rollups
// (../stats/samples.ts).
// Results are memoised per address for a few minutes.
import type { ServerStatsResponse } from "@hype/contracts/servers";
import { ServerStatDailyModel, ServerStatModel } from "@hype/db";

import { aggregateSamples } from "../stats/samples";

const DAY_MS = 86_400_000;
export const SERVER_STATS_TTL_MS = 5 * 60_000;
const CACHE_MAX_ENTRIES = 500;

const utcDayStart = (ms: number) => new Date(Math.floor(ms / DAY_MS) * DAY_MS);
const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/** MAX(players - bots) per UTC day of `ip` in [from, to): raw samples and hourly rollups. */
const peakByDay = (ip: string, from?: Date, to?: Date) =>
	aggregateSamples<{ _id: string; peak: number }>({ from, ip, to }, [
		{
			$group: {
				_id: { $dateToString: { date: "$date", format: "%Y-%m-%d" } },
				peak: { $max: "$humansMax" },
			},
		},
	]);

/**
 * Roll up every completed UTC day of `address` not yet in `server_stat_daily`
 * (the last rolled day is recomputed too, in case samples arrived late).
 * Idempotent: each day's peak is recomputed from its samples and upserted.
 */
export async function rollupServerStats(
	address: string,
	now = Date.now()
): Promise<number> {
	const today = utcDayStart(now);
	const last = await ServerStatDailyModel.findOne({ ip: address })
		.sort({ day: -1 })
		.select("day")
		.lean();
	const from = last ? new Date(`${last.day}T00:00:00.000Z`) : null;
	if (from && from.getTime() >= today.getTime()) {
		return 0;
	}
	const rows = await peakByDay(address, from ?? undefined, today);
	if (rows.length === 0) {
		return 0;
	}
	await ServerStatDailyModel.bulkWrite(
		rows.map((r) => ({
			updateOne: {
				filter: { day: r._id, ip: address },
				update: { $set: { peak: r.peak } },
				upsert: true,
			},
		})),
		{ ordered: false }
	);
	return rows.length;
}

async function computeServerStats(
	address: string,
	now: number
): Promise<ServerStatsResponse> {
	await rollupServerStats(address, now);
	const today = utcDayStart(now);
	const [days, todayPeak, recent] = await Promise.all([
		ServerStatDailyModel.find({ ip: address })
			.sort({ day: 1 })
			.select("day peak")
			.lean(),
		peakByDay(address, today),
		ServerStatModel.find({
			date: { $gte: new Date(now - DAY_MS) },
			ip: address,
		})
			.sort({ date: 1 })
			.select("date players bots")
			.lean(),
	]);
	const allTime = days.map((d) => ({
		day: d.day,
		players: Math.max(0, d.peak),
	}));
	const [current] = todayPeak;
	if (current && current._id === dayKey(today)) {
		allTime.push({ day: current._id, players: Math.max(0, current.peak) });
	}
	return {
		allTime,
		last24h: recent.map((r) => ({
			date: r.date.toISOString(),
			players: Math.max(0, r.players - r.bots),
		})),
	};
}

const cache = new Map<
	string,
	{ at: number; value: Promise<ServerStatsResponse> }
>();

/** Drop memoised stats (tests). */
export function clearServerStatsCache(): void {
	cache.clear();
}

/**
 * Legacy load_server_stats.php for one server address:
 * all-time = MAX(players - bots) per UTC day, last 24h = players - bots samples.
 * Memoised for `SERVER_STATS_TTL_MS` per address (concurrent callers share one query).
 */
export function getServerStats(
	address: string,
	now = Date.now()
): Promise<ServerStatsResponse> {
	const hit = cache.get(address);
	if (hit && now - hit.at < SERVER_STATS_TTL_MS && now >= hit.at) {
		return hit.value;
	}
	const value = computeServerStats(address, now);
	if (cache.size >= CACHE_MAX_ENTRIES) {
		cache.clear();
	}
	cache.set(address, { at: now, value });
	value.catch(() => {
		if (cache.get(address)?.value === value) {
			cache.delete(address);
		}
	});
	return value;
}
