// Work package: events
// Legacy: event_report_daily.php (Discord digest of today's events)
import { reportToday } from "../services/events/reports";
import { defineJob } from "./types";

export const job = defineJob({
	name: "event-report-daily",
	async run(ctx) {
		// Idempotent: one digest per UTC day (kind "daily", slot YYYY-MM-DD).
		const result = await reportToday(new Date());
		ctx.log("today's calendar report", { ...result });
		return result;
	},
	schedule: "5 0 * * *", // daily 00:05 UTC
	timeoutMs: 5 * 60_000,
});
