// Work package: progression
// Legacy: reset_weeklyrewards.php (UPDATE user SET weekly_5h/15h/30h = 0)
// Idempotent: reopens only tiers granted before this week, so a late or
// repeated run never pays a tier twice (#1206). Then tells the players whose
// in-game hours already reach a tier that it is ready to claim on titan.tf
// (once per player and week).
import {
	notifyClaimableTiers,
	resetWeeklyFlags,
} from "../services/game/players-chat/weekly-claim";

import { defineJob } from "./types";

export const job = defineJob({
	catchUp: true,
	name: "reset-weekly-rewards",
	onTheMinute: true,
	resume: true,
	async run(ctx) {
		const reopened = await resetWeeklyFlags(ctx.startedAt);
		const notified = await notifyClaimableTiers(ctx.startedAt);
		ctx.log("weekly playtime rewards reset", { notified, reopened });
		return { notified, reopened };
	},
	schedule: "0 0 * * 1", // weekly, Monday 00:00 UTC
});
