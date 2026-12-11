// Work package: coinflip. Extra scheduled jobs owned by this package (append here).
import { expireOpenCoinflips } from "../services/coinflip/coinflips";
import type { Job } from "./types";
import { defineJob } from "./types";

/**
 * Cancel open coinflips nobody joined within COINFLIP_EXPIRY_MS (new; legacy
 * kept the host's items locked forever) and return the items to the host.
 * The delayed job queue runs it when an open flip reaches its expiry
 * (jobs/stream/arm-rules.ts); the hourly schedule is the backstop.
 */
export const expireCoinflips = defineJob({
	name: "coinflip-expire-open",
	async run(ctx) {
		const result = await expireOpenCoinflips();
		ctx.log("expired open coinflips", result);
		return result;
	},
	schedule: "17 * * * *", // hourly backstop at :17
});

export const coinflipJobs: Job[] = [expireCoinflips];
