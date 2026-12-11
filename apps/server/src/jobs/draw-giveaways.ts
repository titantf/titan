// Work package: casino
// Legacy: draw_giveaways.php. Resolves giveaways whose endsAt has passed:
// provably fair winner among the entrants, or items returned to the host when
// nobody entered. Idempotent (status CAS per giveaway).
// The delayed job queue runs it at each giveaway's endsAt
// (jobs/stream/arm-rules.ts); the hourly schedule is the backstop.
import { drawExpiredGiveaways } from "../services/casino/giveaway";
import { defineJob } from "./types";

export const job = defineJob({
	name: "draw-giveaways",
	async run(ctx) {
		const results = await drawExpiredGiveaways();
		if (results.length > 0) {
			ctx.log("giveaways drawn", { count: results.length });
		}
		return results;
	},
	schedule: "2 * * * *", // hourly backstop
});
