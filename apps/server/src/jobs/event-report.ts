// Work package: events
// Legacy: event_report.php (Discord post for events starting this minute).
// The delayed job queue runs it at each event's startAt (re-armed when the
// event is edited, jobs/stream/arm-rules.ts). The backstop runs every 5
// minutes: reportLiveNow only catches up events that started within the last
// LIVE_CATCHUP_MS (10 minutes), so a slower backstop could drop a post.
import { reportLiveNow } from "../services/events/reports";
import { defineJob } from "./types";

export const job = defineJob({
	name: "event-report",
	async run(ctx) {
		// Idempotent: each event is claimed once (EventAnnouncement kind "live").
		const result = await reportLiveNow(new Date());
		if (result.events.length > 0) {
			ctx.log("announced live events", { ...result });
		}
		return result;
	},
	schedule: "*/5 * * * *",
	timeoutMs: 60_000,
});
