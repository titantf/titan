// Work package: progression
// Legacy: reset_weeklyrewards.php (UPDATE user SET weekly_5h/15h/30h = 0)
// Idempotent: only touches profiles with a non-zero flag; re-running is a no-op.
import { ProfileModel } from "@hype/db";

import { defineJob } from "./types";

export const job = defineJob({
	name: "reset-weekly-rewards",
	async run(ctx) {
		const result = await ProfileModel.updateMany(
			{
				$or: [
					{ "weekly.h5": { $ne: 0 } },
					{ "weekly.h15": { $ne: 0 } },
					{ "weekly.h30": { $ne: 0 } },
				],
			},
			{ $set: { "weekly.h5": 0, "weekly.h15": 0, "weekly.h30": 0 } }
		);
		ctx.log("weekly playtime rewards reset", {
			profiles: result.modifiedCount,
		});
		return { profiles: result.modifiedCount };
	},
	schedule: "0 0 * * 1", // weekly, Monday 00:00 UTC
});
