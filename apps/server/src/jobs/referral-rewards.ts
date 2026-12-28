// Referral rewards (services/core/referral-rewards.ts, #4056).
import { sweepReferrals } from "../services/core/referral-rewards";
import { defineJob } from "./types";

/**
 * Pays both players of every referral that reached the bar, and closes the ones
 * over a limit or out of time. The referrals page and `!invite` do the same for
 * one player at once. Each referral is paid once, whoever gets to it first.
 */
export const referralRewardsJob = defineJob({
	name: "core-referral-rewards",
	partFailed:
		"Some players did not get their referral reward. It tries again every 10 minutes.",
	async run(ctx) {
		const result = await sweepReferrals(ctx.startedAt, { signal: ctx.signal });
		if (result.closed + result.paid + result.failed > 0) {
			ctx.log("referrals settled", { ...result });
		}
		return result;
	},
	schedule: "*/10 * * * *",
});
