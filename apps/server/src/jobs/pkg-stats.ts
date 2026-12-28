// Work package: stats — extra scheduled jobs owned by this package (append here).
import { ENV } from "../env.server";
import { refreshPetDex } from "../services/inventory/pets/dex";
import { refreshPetBoards } from "../services/inventory/pets/leaderboard";
import { saveRecentDays } from "../services/player-return/days";
import { parseRetentionMode } from "../services/retention/switch";
import { repairBotCounts } from "../services/stats/bot-count-repair";
import { refreshRichest } from "../services/stats/richest-leaderboard";
import { runSampleCompression } from "../services/stats/sample-rollup";
import { saveServerStats } from "../services/stats/server-stat";
import { refreshStatisticsSnapshot } from "../services/stats/statistics";
import { defineJob, type Job } from "./types";

/**
 * Regenerates the statistics page every night at 00:14 UTC, after the UTC
 * day its buckets are keyed by has rolled over (legacy api/statistics.php ran at
 * midnight in Singapore). Upserts a single snapshot document, so re-runs
 * are harmless. Heavy, so not in a minute that many other jobs share (#2032).
 */
const statsSnapshot = defineJob({
	name: "stats-snapshot",
	resume: true,
	async run(ctx) {
		const result = await refreshStatisticsSnapshot();
		ctx.log("statistics snapshot refreshed", { durationMs: result.durationMs });
		return result;
	},
	schedule: "14 0 * * *",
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

/**
 * The player counts of 13 to 23 December took the bots off twice (#2043).
 * Logs what there is to repair, repairs it, and is one read from then on.
 */
const repairBotCountsJob = defineJob({
	name: "repair-bot-counts",
	async run(ctx) {
		const found = await repairBotCounts({ dryRun: true });
		if (!found) {
			return { done: true };
		}
		ctx.log("player counts to repair", { ...found });
		const report = await repairBotCounts();
		ctx.log("player counts repaired", { ...report });
		return report;
	},
	runOnStart: true,
	schedule: "23 * * * *",
	timeoutMs: 20 * 60_000,
});

/**
 * The Richest board (#107): prices every inventory in the game, so it runs
 * here and not in a request. Each run works the board out only when the
 * stored one is an hour old, so the 15 minute schedule and the run at each
 * API start add nothing while it is fresh.
 */
const richestBoard = defineJob({
	name: "richest-board",
	async run(ctx) {
		const result = await refreshRichest(new Date(), ctx.signal);
		if (result.refreshed) {
			ctx.log("richest board worked out", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "*/15 * * * *",
	timeoutMs: 15 * 60_000,
});

/**
 * The pet boards (#2592) and the numbers of the Petdex (#3608): reads every pet
 * and the history of every pet item, at most once an hour, like the Richest
 * board.
 */
const petsBoard = defineJob({
	name: "pets-board",
	async run(ctx) {
		const result = await refreshPetBoards(new Date(), ctx.signal);
		if (result.refreshed) {
			ctx.log("pet boards worked out", { ...result });
		}
		const dex = await refreshPetDex(new Date(), ctx.signal);
		if (dex.refreshed) {
			ctx.log("petdex numbers worked out", { ...dex });
		}
		return { boards: result, dex };
	},
	runOnStart: true,
	schedule: "*/15 * * * *",
	timeoutMs: 15 * 60_000,
});

/**
 * How many players connected, got in, stayed and came back (#2091), counted
 * from play time that is deleted after 40 days. Each day is counted again
 * until its 7 days to come back are over; a count replaces the older one.
 */
const playerReturn = defineJob({
	name: "player-return",
	resume: true,
	async run(ctx) {
		const result = await saveRecentDays(new Date(), ctx.signal);
		ctx.log("player return days counted", { ...result });
		return result;
	},
	schedule: "20 0 * * *",
	timeoutMs: 10 * 60_000,
});

export const statsJobs: Job[] = [
	statsSnapshot,
	saveServerStat,
	statsRollup,
	repairBotCountsJob,
	richestBoard,
	petsBoard,
	playerReturn,
];
