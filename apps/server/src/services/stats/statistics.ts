// Statistics dashboard (load_statistics.php → api/statistics.html, shown by
// statistics.php). Computed by the `stats-snapshot` job and stored in
// StatisticsSnapshot; GET /api/stats/statistics serves the latest snapshot.
// Sections: ./statistics-overview, ./statistics-series, ./statistics-servers.
import type { StatisticsData } from "@hype/contracts/stats";
import { ProfileModel, StatisticsSnapshotModel } from "@hype/db";

import { STATS_TIME_ZONE } from "./formulas";
import { overview } from "./statistics-overview";
import { chat, games, players } from "./statistics-series";
import { servers } from "./statistics-servers";

export const STATISTICS_KEY = "statistics";

/**
 * Zone of the statistics series' day ("YYYY-MM-DD") and hour ("HH:00") keys:
 * UTC, like every other day series (servers/stats, profile analysis).
 */
export const STATISTICS_TIME_ZONE = STATS_TIME_ZONE;

export async function computeStatistics(): Promise<StatisticsData> {
	const [o, g, s, p, c] = await Promise.all([
		overview(),
		games(),
		servers(),
		players(),
		chat(),
	]);
	return { chat: c, games: g, overview: o, players: p, servers: s };
}

/** Compute and upsert the snapshot (idempotent: one document per key). */
export async function refreshStatisticsSnapshot() {
	const started = Date.now();
	const data = await computeStatistics();
	const generatedAt = new Date();
	await StatisticsSnapshotModel.updateOne(
		{ key: STATISTICS_KEY },
		{ $set: { data, durationMs: Date.now() - started, generatedAt } },
		{ upsert: true }
	);
	return { durationMs: Date.now() - started, generatedAt };
}

type RefreshResult = Awaited<ReturnType<typeof refreshStatisticsSnapshot>>;
let inflight: Promise<RefreshResult> | null = null;

/** Recompute at most once at a time per process; concurrent callers share the run. */
export function refreshStatisticsOnce(): Promise<RefreshResult> {
	inflight ??= refreshStatisticsSnapshot().finally(() => {
		inflight = null;
	});
	return inflight;
}

async function latestSnapshot() {
	const doc = await StatisticsSnapshotModel.findOne({
		key: STATISTICS_KEY,
	}).lean();
	return doc
		? { data: doc.data as StatisticsData, generatedAt: doc.generatedAt }
		: null;
}

/** Latest snapshot; computes one on first use (single-flight per process). */
export async function getStatisticsSnapshot(): Promise<{
	data: StatisticsData;
	generatedAt: Date;
}> {
	const existing = await latestSnapshot();
	if (existing) {
		return existing;
	}
	await refreshStatisticsOnce();
	const fresh = await latestSnapshot();
	if (!fresh) {
		throw new Error("Statistics snapshot missing after refresh");
	}
	return fresh;
}

/** Random player avatars for the statistics banner (legacy: 500 × ORDER BY RAND()). */
export async function randomAvatars(size: number): Promise<string[]> {
	const rows = await ProfileModel.aggregate<{ avatar: string }>([
		{ $match: { avatar: { $nin: ["", null] } } },
		{ $sample: { size } },
		{ $project: { _id: 0, avatar: 1 } },
	]);
	return rows.map((r) => r.avatar);
}
