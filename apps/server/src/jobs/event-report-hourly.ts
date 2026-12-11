// Work package: events
// Legacy: event_report_hourly.php (events starting within the next hour)
import { reportComingUp } from "../services/events/reports";
import { defineJob } from "./types";

export const job = defineJob({
	name: "event-report-hourly",
	async run(ctx) {
		// Idempotent: each event is announced at most once (kind "hourly").
		const result = await reportComingUp(new Date());
		ctx.log("coming up next report", { ...result });
		return result;
	},
	schedule: "0 * * * *", // hourly
	timeoutMs: 5 * 60_000,
});
