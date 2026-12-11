// Work package: admin
// Legacy: update_avatars.php — up to 16 batches of 250 random profiles with a
// missing avatar, refreshed from Steam GetPlayerSummaries (avatarfull).
// Idempotent: only profiles whose avatar is still missing are written.
import { ENV } from "../env.server";
import { backfillAvatars } from "../services/admin/avatars";
import { defineJob } from "./types";

export const job = defineJob({
	name: "update-avatars",
	async run(ctx) {
		if (!ENV.STEAM_API_KEY) {
			ctx.log("STEAM_API_KEY not set; skipping");
			return { skipped: true };
		}
		const result = await backfillAvatars({
			apiKey: ENV.STEAM_API_KEY,
			log: ctx.log,
			signal: ctx.signal,
		});
		ctx.log("done", { ...result });
		return result;
	},
	schedule: "15 * * * *", // hourly at :15
});
