// Marketplace buy orders and sales history: scheduled jobs (registered in
// ./pkg-market.ts). Both are idempotent: a second run finds nothing to do.
import { expireBuyOrders } from "../services/market/buy-orders";
import { rollupDailyBuckets } from "../services/market/sales-rollup";
import { defineJob } from "./types";

/** Close buy orders past their 30 days: refund what they hold, tell the buyer. */
export const expireBuyOrdersJob = defineJob({
	name: "expire-buy-orders",
	partFailed:
		"Some buy orders on the Marketplace that ran out are still open, and their buyers did not get their credits back. It tries again every 15 minutes.",
	async run(ctx) {
		const result = await expireBuyOrders(new Date());
		ctx.log("expired buy orders", { ...result });
		return result;
	},
	schedule: "*/15 * * * *",
});

/**
 * Roll finished UTC days of sales into one bucket per item and day (the long
 * ranges of the price chart read them). Hourly at :05, so a day is written
 * five minutes after it ends and rewritten harmlessly afterwards.
 */
export const marketDailyBucketsJob = defineJob({
	name: "market-daily-buckets",
	async run(ctx) {
		const result = await rollupDailyBuckets(new Date());
		ctx.log("rolled daily price buckets", result);
		return result;
	},
	schedule: "5 * * * *",
});
