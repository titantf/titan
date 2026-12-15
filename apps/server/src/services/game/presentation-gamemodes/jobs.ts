// Game domain: presentation-gamemodes — scheduled jobs (aggregated by apps/server/src/jobs/pkg-game.ts).
import { defineJob, type Job } from "../../../jobs/types";
import { foldPendingLegends } from "../../legends/fold";
import { settleLegends } from "../../legends/rewards";

/**
 * `legends-fold` (every 10 min): folds legend pool deltas an interrupted
 * after-commit step left pending (services/legends/fold.ts). The fold runs
 * inline after each commit; this is the backstop.
 */
export const legendsFoldJob = defineJob({
	name: "legends-fold",
	async run() {
		return await foldPendingLegends();
	},
	schedule: "*/10 * * * *",
});

/**
 * `legends-settle` (hourly): pays the banners of a beaten legend the fold
 * could not pay, and the legends' own banners once their season ended
 * (services/legends/rewards.ts).
 */
export const legendsSettleJob = defineJob({
	name: "legends-settle",
	async run(ctx) {
		const result = await settleLegends(new Date());
		if (result.bosses + result.settled > 0) {
			ctx.log("legends settled", { ...result });
		}
		return result;
	},
	schedule: "27 * * * *",
});

export const presentationGamemodesGameJobs: Job[] = [
	legendsFoldJob,
	legendsSettleJob,
];
