// Work package: progression — extra scheduled jobs owned by this package (append here).
import { playerContractsLifecycleJob } from "../services/player-contracts/jobs";
import {
	broadcastRestock,
	restockContracts,
} from "../services/progression/contracts";
import { runSeasonRollover } from "../services/progression/seasons/freeze";
import type { Job } from "./types";
import { defineJob } from "./types";

/**
 * Legacy: dailyjobs.php (cron with a hardcoded GET key; `?new` restocked only
 * empty contracts). Restock is self-limiting (never exceeds maxQuantity) and
 * the scheduler's Mongo lock prevents overlapping runs, so it is safe to re-run.
 * Manual "new only" restock: POST /api/progression/admin/contracts/restock.
 */
export const restockContractsJob = defineJob({
	name: "restock-contracts",
	async run(ctx) {
		const now = ctx.startedAt;
		const result = await restockContracts({
			now,
			runKey: `${ctx.trigger}:${now.toISOString().slice(0, 13)}`,
		});
		const broadcast = await broadcastRestock(now);
		ctx.log("contracts restocked", { ...result, broadcast });
		return { ...result, broadcast };
	},
	schedule: "0 0 * * *", // daily 00:00 UTC
});

/**
 * Seasons (UTC calendar months): opens the current month's season (Season
 * 1 at once when none exists) and freezes every season that ended 10 minutes
 * ago: final standings, then the season badges. Idempotent; a run that stopped
 * halfway is finished by the next one.
 */
export const seasonRolloverJob = defineJob({
	name: "season-rollover",
	async run(ctx) {
		const result = await runSeasonRollover(ctx.startedAt, {
			signal: ctx.signal,
		});
		ctx.log("seasons rolled over", {
			current: result.current,
			frozen: result.frozen.map((f) => f.season),
		});
		return result;
	},
	schedule: "*/5 * * * *",
	timeoutMs: 30 * 60_000,
});

export const progressionJobs: Job[] = [
	restockContractsJob,
	playerContractsLifecycleJob,
	seasonRolloverJob,
];
