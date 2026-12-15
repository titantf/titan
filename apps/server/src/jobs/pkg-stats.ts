// Work package: stats — extra scheduled jobs owned by this package (append here).
import { ENV } from "../env.server";
import { parseRetentionMode } from "../services/retention/switch";
import { runSampleCompression } from "../services/stats/sample-rollup";
import { saveServerStats } from "../services/stats/server-stat";
import { refreshStatisticsSnapshot } from "../services/stats/statistics";
import { defineJob, type Job } from "./types";

/**
 * Regenerates the statistics page every night at 00:10 UTC, after the UTC
 * day its buckets are keyed by has rolled over (legacy api/statistics.php ran at
 * midnight in Singapore). Upserts a single snapshot document, so re-runs
 * are harmless.
 */
const statsSnapshot = defineJob({
	name: "stats-snapshot",
	async run(ctx) {
		const result = await refreshStatisticsSnapshot();
		ctx.log("statistics snapshot refreshed", { durationMs: result.durationMs });
		return result;
	},
	schedule: "10 0 * * *",
	timeoutMs: 20 * 60_000,
});

/**
 * Legacy save_server_stat.php: per-server + network-wide player/bot counts
 * from live heartbeats into server_stat. Rows are keyed by a 5-minute slot,
 * so running twice in the same slot overwrites instead of duplicating.
 */
const saveServerStat = defineJob({
	name: "save-server-stat",
	async run(ctx) {
		const result = await saveServerStats();
		ctx.log("server stats saved", {
			players: result.players,
			servers: result.servers,
		});
		return result;
	},
	schedule: "*/5 * * * *",
	timeoutMs: 2 * 60_000,
});

/**
 * Downsampling of the player-count samples: rolls every completed UTC hour
 * of server_stats into server_stat_hours (kept for good), then deletes raw
 * samples older than RAW_SAMPLE_DAYS once their day is rolled up and checked.
 * RETENTION_MODE gates the delete ("off": roll up only). Joins, leaves, chat
 * and notifications are never compressed.
 */
const statsRollup = defineJob({
	name: "stats-rollup",
	async run(ctx) {
		return await runSampleCompression({
			log: ctx.log,
			mode: parseRetentionMode(ENV.RETENTION_MODE),
			signal: ctx.signal,
		});
	},
	schedule: "7 * * * *",
	timeoutMs: 20 * 60_000,
});

export const statsJobs: Job[] = [statsSnapshot, saveServerStat, statsRollup];
