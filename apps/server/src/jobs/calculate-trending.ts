// Work package: forum
// Legacy: calculate_trending.php (forum_thread.score decays by 2.5, floor 0).
// Idempotent per 30-minute slot (see services/forum/trending.ts).
import { decayTrending } from "../services/forum/trending";
import { defineJob } from "./types";

export const job = defineJob({
	name: "calculate-trending",
	async run(ctx) {
		const result = await decayTrending(ctx.startedAt);
		ctx.log(
			result.skipped
				? "already decayed in this slot"
				: `decayed ${result.updated} threads`,
			result
		);
		return result;
	},
	schedule: "*/30 * * * *", // every 30 minutes
});
