// Game domain: challenges-contracts. Scheduled jobs (aggregated by apps/server/src/jobs/pkg-game.ts).
import type { Job } from "../../../jobs/types";
import { defineJob } from "../../../jobs/types";
import { foldPendingCommunityWeeks } from "./community-fold";
import { sweepOverdueContracts } from "./contract-sweep";

/**
 * `game-contracts-overdue`: unfinished job and class runs still open 2 days
 * after their deadline become `overdue` and are charged the overdue fee;
 * unfinished side runs `expire` at their deadline at no cost. Finished runs
 * are never charged (./contract-sweep.ts). The delayed job queue runs it at
 * each open run's overdue time (./overdue.ts,
 * apps/server/src/jobs/stream/arm-rules.ts); the hourly schedule is the
 * backstop.
 */
export const contractsOverdueJob = defineJob({
	name: "game-contracts-overdue",
	async run(ctx) {
		const result = await sweepOverdueContracts(new Date());
		if (result.marked + result.expired > 0) {
			ctx.log("overdue contracts", { ...result });
		}
		return result;
	},
	schedule: "13 * * * *",
});

/**
 * `game-community-fold` (every 10 min): folds community week deltas an
 * interrupted after-commit step left pending (./community-fold.ts). The fold
 * runs inline after each commit; this is the backstop.
 */
export const communityFoldJob = defineJob({
	name: "game-community-fold",
	async run() {
		return await foldPendingCommunityWeeks();
	},
	schedule: "*/10 * * * *",
});

export const challengesContractsGameJobs: Job[] = [
	contractsOverdueJob,
	communityFoldJob,
];
