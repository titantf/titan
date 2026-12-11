// Work package: inventory — extra scheduled jobs owned by this package (append here).
import { returnBankedItems } from "../services/inventory";
import type { Job } from "./types";
import { defineJob } from "./types";

/**
 * The players' bank was retired (3 Dec 2026). Every minute (UTC): items that
 * still lie in the old bank, held by no game, go back to their owners'
 * inventories, up to 5000 per run, each with one item history entry. A moved
 * row is closed, so a repeated run changes nothing; rows the legacy import
 * adds later are picked up the same way. One small index read when there is
 * nothing to move.
 */
export const returnBankedItemsJob = defineJob({
	name: "return-banked-items",
	async run(ctx) {
		const returned = await returnBankedItems();
		if (returned > 0) {
			ctx.log("returned banked items to inventories", { returned });
		}
		return { returned };
	},
	schedule: "* * * * *",
});

export const inventoryJobs: Job[] = [returnBankedItemsJob];
