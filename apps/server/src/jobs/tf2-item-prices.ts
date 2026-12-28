// TF2 item prices of the Outpost from backpack.tf's listings (#1375).
// Registered in ./pkg-market.ts.
import { HTTP_UNAUTHORIZED } from "../services/tf2/prices/backpack-tf";
import { refreshNextPrice } from "../services/tf2/prices/refresh";
import { defineJob } from "./types";

/**
 * What staff read after a refusal. One alone can pass by itself: on 27 Dec
 * 2026 the same token worked again 25 minutes later (#3553).
 */
export function refusalAlert(status?: number): {
	kind: string;
	message: string;
} {
	return status === HTTP_UNAUTHORIZED
		? {
				kind: "backpack-tf-token",
				message:
					"backpack.tf answered 401 to the item prices: it says the access token is not valid. The next try is in an hour. If that is refused too, the token needs renewing",
			}
		: {
				kind: "backpack-tf-blocked",
				message: `backpack.tf answered ${status} to the item prices: it turned the request away, but not for a wrong token, which gets 401. The next try is in an hour`,
			};
}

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
			const { kind, message } = refusalAlert(result.status);
			await ctx.alert(kind, message, { status: result.status });
		}
		if (result.name) {
			ctx.log("read a TF2 item price", { ...result });
		}
		return result;
	},
	schedule: "* * * * *",
});
