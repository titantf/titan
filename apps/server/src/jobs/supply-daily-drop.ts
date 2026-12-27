// Supply Store daily rotation (services/commerce/supply/daily-drop.ts): at
// 00:00 UTC the day's drop and deals go on sale. Every minute so a replica
// that was down at midnight catches up; a day that has its rotation costs one
// index lookup, and the unique day keeps it to one rotation per day. Its
// first run also raises offers saved below the 1 day delivery floor
// (supply/delivery-floor.ts, once).
import { ensureDailyDrop } from "../services/commerce/supply/daily-drop";
import { raiseDeliveryFloorOnce } from "../services/commerce/supply/delivery-floor";
import { defineJob } from "./types";

export const supplyDailyDrop = defineJob({
	name: "commerce-supply-daily-drop",
	onTheMinute: true,
	async run(ctx) {
		const floor = await raiseDeliveryFloorOnce();
		if (floor) {
			ctx.log("raised Supply Store offers to the 1 day delivery floor", floor);
		}
		const result = await ensureDailyDrop();
		if (result.created) {
			ctx.log("put the Supply Store daily rotation on sale", { ...result });
		}
		return { ...result };
	},
	schedule: "* * * * *", // every minute
});
