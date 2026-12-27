// Today's deals in the shop (services/commerce/daily-sales.ts): at 00:00 UTC
// yesterday's discounts come off and new items go on sale. Every minute so a
// replica that was down at midnight catches up; a day that has its deals costs
// two index lookups, and the unique day keeps it to one roll per day.
import { ensureDailySales } from "../services/commerce/daily-sales";
import { defineJob } from "./types";

export const shopDailySales = defineJob({
	name: "commerce-shop-daily-sales",
	onTheMinute: true,
	async run(ctx) {
		const result = await ensureDailySales();
		if (result.changed) {
			ctx.log("changed the daily shop deals", { ...result });
		}
		return { ...result };
	},
	schedule: "* * * * *", // every minute
});
