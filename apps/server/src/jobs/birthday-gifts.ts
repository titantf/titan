// Birthday gifts between friends (services/birthday-gifts).
import { runBirthdayAlerts } from "../services/birthday-gifts/alerts";
import { returnOrphanedGifts } from "../services/birthday-gifts/returns";
import { defineJob, type Job } from "./types";

/**
 * "It's <name>'s birthday" to each friend at the start of the birthday. A
 * birthday starts at the player's own midnight, and some time zones are a
 * half or three quarters of an hour off UTC, so the run is every 15 minutes
 * (deduped per friend and birthday, so a repeat tells nobody twice).
 */
const birthdayAlerts = defineJob({
	name: "birthday-alerts",
	async run(ctx) {
		const result = await runBirthdayAlerts(ctx.startedAt, ctx.signal);
		if (result.told > 0 || result.failed > 0) {
			ctx.log("birthday alerts", { ...result });
		}
		return result;
	},
	schedule: "*/15 * * * *",
	timeoutMs: 5 * 60_000,
});

/** Wrapped gifts whose receiver's account is gone go back to their sender. */
const returnOrphans = defineJob({
	name: "birthday-gifts-return-orphans",
	async run(ctx) {
		const result = await returnOrphanedGifts(ctx.startedAt, ctx.signal);
		if (result.failed > 0) {
			await ctx.alert(
				"birthday-gifts-return-failed",
				`${result.failed} birthday gifts to removed accounts could not be returned and are still wrapped.`,
				{ failed: result.failed }
			);
		}
		return result;
	},
	schedule: "17 * * * *",
	timeoutMs: 5 * 60_000,
});

export const birthdayGiftJobs: Job[] = [birthdayAlerts, returnOrphans];
