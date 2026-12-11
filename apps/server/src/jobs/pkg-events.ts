// Work package: events — extra scheduled jobs owned by this package (append here).
import { startDailyRaid } from "../services/events/reports";
import { adventJobs } from "./pkg-advent";
import { secretSantaJobs } from "./secret-santa";
import type { Job } from "./types";
import { defineJob } from "./types";

/** Legacy dailyraid.php: pick a new 2x gems/XP gamemode every day. */
const dailyRaid = defineJob({
	name: "daily-raid",
	async run(ctx) {
		// Idempotent: one raid per UTC day (unique DailyRaid.day).
		const { created, raid } = await startDailyRaid(new Date());
		ctx.log(created ? "daily raid started" : "daily raid already set", {
			gamemode: raid?.gamemode,
		});
		return { created, gamemode: raid?.gamemode ?? null };
	},
	schedule: "1 0 * * *", // daily 00:01 UTC
	timeoutMs: 5 * 60_000,
});

// The seasonal event jobs (advent calendar: ./pkg-advent.ts, Secret Santa:
// ./secret-santa.ts) are registered here because jobs/index.ts is on the
// long-file baseline and must not grow.
export const eventsJobs: Job[] = [dailyRaid, ...adventJobs, ...secretSantaJobs];
