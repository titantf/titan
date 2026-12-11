// Work package: Fort Fortune (arcade). Scheduled jobs owned by this package (append here).
import { expireFortunePending } from "../services/fortune/expire";
import type { Job } from "./types";
import { defineJob } from "./types";

/**
 * Plays out pending attacks and raids past their time for players who left:
 * an attack pays its smaller amount, a raid gives the crates not opened back
 * to its target. A player's own next call does the same for them first.
 */
export const expireFortune = defineJob({
	name: "fortune-expire-pending",
	async run(ctx) {
		const result = await expireFortunePending({ signal: ctx.signal });
		ctx.log("played out expired fortune actions", { ...result });
		return result;
	},
	schedule: "*/5 * * * *", // every 5 minutes
});

export const fortuneJobs: Job[] = [expireFortune];
