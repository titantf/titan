// Supply Store: deliver the orders whose delivery time has come (every
// minute). Idempotent: an order is delivered by the run whose conditional
// status update matched, so a second run, or a second replica, finds nothing.
import { deliverDueOrders } from "../services/commerce/supply/delivery";
import { defineJob } from "./types";

export const supplyDelivery = defineJob({
	name: "commerce-supply-delivery",
	onTheMinute: true,
	async run(ctx) {
		const run = await deliverDueOrders(new Date(), ctx.signal);
		if (run.failed.length > 0) {
			await ctx.alert(
				"supply-delivery-failed",
				`${run.failed.length} supply order(s) could not be delivered. Deliver or refund them at /admin/supply/orders.`,
				{ orders: run.failed.slice(0, 20) }
			);
		}
		ctx.log("delivered supply orders", {
			delivered: run.delivered,
			due: run.due,
			failed: run.failed.length,
		});
		return {
			delivered: run.delivered,
			due: run.due,
			failed: run.failed.length,
		};
	},
	schedule: "* * * * *", // every minute
});
