import { recheckBonuses } from "../services/challenges/bonus-recheck";
import { defineJob } from "./types";

/**
 * The bonus of a campaign contract that staff made shorter (#5271), for the
 * players who had done enough by then (services/challenges/bonus-recheck.ts).
 */
export const bonusRecheckJob = defineJob({
	name: "campaign-bonus-recheck",
	partFailed:
		"Some players did not get the bonus of a campaign contract that staff made shorter. It tries again every 5 minutes.",
	async run(ctx) {
		const report = await recheckBonuses({
			now: ctx.startedAt,
			signal: ctx.signal,
		});
		if (report.packs > 0) {
			ctx.log("bonus of shortened contracts", { ...report });
		}
		return report;
	},
	schedule: "*/5 * * * *",
});
