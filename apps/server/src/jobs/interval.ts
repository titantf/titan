// The time between two runs of a schedule.
import { Cron } from "croner";

/** Interval between the next two runs, or null when there are not two. */
export function scheduleIntervalMs(
	schedule: string,
	from = new Date()
): number | null {
	const cron = new Cron(schedule, { paused: true, timezone: "UTC" });
	try {
		const [a, b] = cron.nextRuns(2, from);
		return a && b ? b.getTime() - a.getTime() : null;
	} finally {
		cron.stop();
	}
}
