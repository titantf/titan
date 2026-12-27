// Birthday gifts between friends, and the yearly one from titan.tf
// (services/birthday-gifts).
import { runBirthdayAlerts } from "../services/birthday-gifts/alerts";
import { returnOrphanedGifts } from "../services/birthday-gifts/returns";
import { runTitanGifts } from "../services/birthday-gifts/titan-gift";
import { defineJob, type Job } from "./types";

/**
 * "It's <name>'s birthday" to each friend at the start of the birthday. A
 * birthday starts at the player's own midnight, and some time zones are a
 * half or three quarters of an hour off UTC, so the run is every 15 minutes
 * (deduped per friend and birthday, so a repeat tells nobody twice).
 */
const birthdayAlerts = defineJob({
	name: "birthday-alerts",
	partFailed:
		"Some friends of a player were not told about their birthday. It tries again every 15 minutes, until the birthday is over.",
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

/**
 * The yearly birthday voucher from titan.tf (#222), from the player's own
 * midnight on. Every run of the day looks again, so a missed or failed one is
 * made up for; nobody gets a second one.
 */
const titanGift = defineJob({
	name: "birthday-titan-gift",
	partFailed:
		"Some players did not get their birthday voucher. It tries again every 15 minutes, until the birthday is over.",
	async run(ctx) {
		const result = await runTitanGifts(ctx.startedAt, ctx.signal);
		if (result.given > 0 || result.failed > 0) {
			ctx.log("birthday gifts from titan.tf", { ...result });
		}
		return result;
	},
	schedule: "*/15 * * * *",
	timeoutMs: 5 * 60_000,
});

export const birthdayGiftJobs: Job[] = [
	birthdayAlerts,
	returnOrphans,
	titanGift,
];
