import { recheckBonuses } from "../services/challenges/bonus-recheck";
import { finishFullSteps } from "../services/challenges/full-steps";
import { defineJob } from "./types";

/**
 * What a campaign contract that staff made easier owes the players who had done
 * enough by then: a step that asks for less now (#6286,
 * services/challenges/full-steps.ts), and the bonus of a shorter contract
 * (#5271, services/challenges/bonus-recheck.ts).
 */
export const bonusRecheckJob = defineJob({
	name: "campaign-bonus-recheck",
	partFailed:
		"Some players did not get a step or the bonus of a campaign contract that staff made easier. It tries again every 5 minutes.",
	async run(ctx) {
		const input = { now: ctx.startedAt, signal: ctx.signal };
		const steps = await finishFullSteps(input);
		if (steps.packs > 0) {
			ctx.log("steps that ask for less now", { ...steps });
		}
		const report = await recheckBonuses(input);
		if (report.packs > 0) {
			ctx.log("bonus of shortened contracts", { ...report });
		}
		return {
			...report,
			failed: report.failed + steps.failed,
			finished: steps.finished,
		};
	},
	schedule: "*/5 * * * *",
});
