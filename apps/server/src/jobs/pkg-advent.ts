// Advent calendar jobs.
import { ensureDefaultCalendar } from "../services/advent/calendar";
import { sendLastDoorReminder } from "../services/advent/reminder";
import { defineJob, type Job } from "./types";

/**
 * Creates the 2026 calendar when it is missing, so it goes live by itself
 * within ten minutes of the release that ships it (doors that passed before
 * that are the snowed-in ones). One indexed read when there is nothing to do.
 */
export const adventEnsureCalendarJob = defineJob({
	name: "advent-ensure-calendar",
	async run(ctx) {
		const result = await ensureDefaultCalendar(ctx.startedAt);
		if (result.plusAdded) {
			ctx.log("advent last door now holds a month of Titan Plus", {
				year: result.year,
			});
		}
		if (result.created) {
			ctx.log("advent calendar created", { ...result });
			if (result.missingItems?.length) {
				await ctx.alert(
					"advent-missing-items",
					`Advent calendar ${result.year}: store items ${result.missingItems.join(", ")} are not in the catalogue. Their doors pay credits instead.`,
					{ missingItems: result.missingItems }
				);
			}
		}
		return result;
	},
	schedule: "*/10 * * * *",
});

/**
 * 18:00 UTC every day; sends only on the day before the last door (24
 * December), once, to players who opened at least 10 doors.
 */
export const adventLastDoorReminderJob = defineJob({
	name: "advent-last-door-reminder",
	async run(ctx) {
		const result = await sendLastDoorReminder(ctx.startedAt);
		if (result.sent > 0) {
			ctx.log("advent last door reminder sent", { ...result });
		}
		return result;
	},
	schedule: "0 18 * * *",
});

export const adventJobs: Job[] = [
	adventEnsureCalendarJob,
	adventLastDoorReminderJob,
];
