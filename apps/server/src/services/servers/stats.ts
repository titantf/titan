// Player-count charts (legacy load_server_stats.php). `server_stat` gets one
// sample per server every few minutes forever, so the all-time chart reads
// per-day peaks from the `server_stat_daily` rollup: completed UTC days are
// rolled up incrementally on read, and only today's samples are scanned raw.
// Days older than the raw keep period come from the hourly rollups
// (../stats/samples.ts).
// A server that moved keeps its chart: the samples name their server, so its
// earlier addresses are read too, each for the time the server had it.
// Results are memoised per address for a few minutes.
import type { ServerStatsResponse } from "@hype/contracts/servers";
import {
	GameServerModel,
	ServerStatDailyModel,
	ServerStatHourModel,
	ServerStatModel,
} from "@hype/db";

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

/** An address and the time a server had it: `from` inclusive, `to` exclusive. */
interface Stay {
	from?: Date;
	ip: string;
	to?: Date;
}

interface Seen {
	_id: string;
	first: Date;
	last: Date;
}

/** First and last sample of a server at each address, by a time field. */
const seenAt = (serverId: unknown, time: "$date" | "$hour") => [
	{ $match: { serverId } },
	{ $group: { _id: "$ip", first: { $min: time }, last: { $max: time } } },
];

/**
 * The addresses of the server that is at `address` now. Somebody else may have
 * had one before or after, so each counts for the server's own time only. The
 * first has no start (old samples do not name their server), the last no end.
 */
async function staysOf(address: string, now: number): Promise<Stay[]> {
	const server = await GameServerModel.findOne({ address })
		.select({ _id: 1 })
		.lean();
	const rows = server
		? (
				await Promise.all([
					ServerStatModel.aggregate<Seen>(seenAt(server._id, "$date")),
					ServerStatHourModel.aggregate<Seen>(seenAt(server._id, "$hour")),
				])
			).flat()
		: [];
	if (rows.every((row) => row._id === address)) {
		return [{ ip: address }];
	}
	const start = Math.min(...rows.map((row) => row.first.getTime()));
	const stays = [...new Set(rows.map((row) => row._id))].map((ip): Stay => {
		const own = rows.filter((row) => row._id === ip);
		const first = Math.min(...own.map((row) => row.first.getTime()));
		const last = Math.max(...own.map((row) => row.last.getTime()));
		return {
			from: first === start ? undefined : new Date(first),
			ip,
			to: ip === address ? undefined : new Date(last + 1),
		};
	});
	// It moved a moment ago: no sample of its own here yet.
	return stays.some(({ ip }) => ip === address)
		? stays
		: [...stays, { from: new Date(now), ip: address }];
}

const later = (a: Date, b?: Date) => (b && b > a ? b : a);

const daysOf = ({ from, ip, to }: Stay) => ({
	ip,
	...(from || to
		? {
				day: {
					...(from ? { $gte: dayKey(from) } : {}),
					...(to ? { $lte: dayKey(to) } : {}),
				},
			}
		: {}),
});

const samplesOf = ({ from, ip, to }: Stay, since: Date) => ({
	date: { $gte: later(since, from), ...(to ? { $lt: to } : {}) },
	ip,
});

async function computeServerStats(
	address: string,
	now: number
): Promise<ServerStatsResponse> {
	const stays = await staysOf(address, now);
	await Promise.all(stays.map(({ ip }) => rollupServerStats(ip, now)));
	const today = utcDayStart(now);
	const dayAgo = new Date(now - DAY_MS);
	const [days, todayPeaks, recent] = await Promise.all([
		ServerStatDailyModel.find({ $or: stays.map(daysOf) })
			.select("day peak")
			.lean(),
		Promise.all(
			stays
				.filter(({ to }) => !to || to > today)
				.map(({ from, ip, to }) => peakByDay(ip, later(today, from), to))
		),
		ServerStatModel.find({
			$or: stays.map((stay) => samplesOf(stay, dayAgo)),
		})
			.sort({ date: 1 })
			.select("date players bots")
			.lean(),
	]);
	const peaks = new Map<string, number>();
	const count = (day: string, peak: number) =>
		peaks.set(day, Math.max(0, peak, peaks.get(day) ?? 0));
	for (const { day, peak } of days) {
		count(day, peak);
	}
	for (const { _id, peak } of todayPeaks.flat()) {
		if (_id === dayKey(today)) {
			count(_id, peak);
		}
	}
	return {
		allTime: [...peaks]
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.map(([day, players]) => ({ day, players })),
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
