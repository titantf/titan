// TF2 item prices of the Outpost from backpack.tf's listings (#1375).
// Registered in ./pkg-market.ts.
import { refreshNextPrice } from "../services/tf2/prices/refresh";
import { defineJob } from "./types";

/**
 * Every minute, at most one request: the item on a trade that waited longest,
 * then those only seen in a backpack. An item is asked for again after 6
 * hours (24 for a backpack's). Without BACKPACK_TF_ACCESS_TOKEN it does
 * nothing.
 */
export const tf2ItemPricesJob = defineJob({
	name: "tf2-item-prices",
	async run(ctx) {
		const result = await refreshNextPrice();
		if (result.outcome === "refused") {
			await ctx.alert(
				"backpack-tf-token",
				"backpack.tf refused the access token of the item prices"
			);
		}
		if (result.name) {
			ctx.log("read a TF2 item price", { ...result });
		}
		return result;
	},
	schedule: "* * * * *",
});
