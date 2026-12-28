// Work package: events
// Legacy: event_report_daily.php (Discord digest of today's events)
import { reportToday } from "../services/events/reports";
import { singaporeDay } from "../services/events/schedule";
import { defineJob } from "./types";

export const job = defineJob({
	catchUp: true,
	name: "event-report-daily",
	resume: true,
	async run(ctx) {
		const now = ctx.startedAt;
		if (ctx.slot && singaporeDay(ctx.slot).slot !== singaporeDay(now).slot) {
			// Made up after its day ended: posting now would use up the post of
			// the new day, which comes at 07:00.
			ctx.log("the day of this report is over");
			return { events: [], posted: false, skipped: "too-late" };
		}
		// Idempotent: one digest per Singapore day (kind "daily", slot YYYY-MM-DD).
		const result = await reportToday(now);
		ctx.log("today's calendar report", { ...result });
		return result;
	},
	schedule: "0 23 * * *", // daily 07:00 in Singapore
	timeoutMs: 5 * 60_000,
});
