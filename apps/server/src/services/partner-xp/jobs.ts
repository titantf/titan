// Scheduled job of partner servers (listed in jobs/pkg-progression.ts).
import { defineJob } from "../../jobs/types";
import { payHeldPartnerXp } from "./held";

/**
 * `partner-xp-held` (hourly): a player who played on partner servers before
 * they had an account gets the XP that was kept for them (#3925).
 */
export const partnerXpHeldJob = defineJob({
	name: "partner-xp-held",
	partFailed:
		"Some new players did not get the XP they earned on partner servers before they signed up. It tries again every hour.",
	async run(ctx) {
		const result = await payHeldPartnerXp({
			now: ctx.startedAt,
			signal: ctx.signal,
		});
		if (result.players > 0) {
			ctx.log("kept partner XP paid", { ...result });
		}
		return result;
	},
	schedule: "52 * * * *",
});
