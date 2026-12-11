// Work package: market. Extra scheduled jobs owned by this package (append here).
import { expireOffers } from "../services/market/trades";
import { expireBuyOrdersJob, marketDailyBucketsJob } from "./market-exchange";
import { tradePostsSweepJob } from "./trade-posts-sweep";
import type { Job } from "./types";
import { defineJob } from "./types";

/**
 * Legacy check_offers.php: expire pending trade offers 14 days after creation.
 * The delayed job queue runs it at each pending offer's expiry
 * (jobs/stream/arm-rules.ts); the hourly schedule is the backstop.
 */
export const expireTradeOffersJob = defineJob({
	name: "expire-trade-offers",
	async run(ctx) {
		const result = await expireOffers(new Date());
		ctx.log("expired trade offers", result);
		return result;
	},
	schedule: "19 * * * *",
});

export const marketJobs: Job[] = [
	expireTradeOffersJob,
	tradePostsSweepJob,
	expireBuyOrdersJob,
	marketDailyBucketsJob,
];
