// Most schedules meet at the same minutes, and all of them used to start at
// second 0: at every ten-minute mark about ninety jobs asked the database at the
// same moment, and players waited for them (#2032). Each job has a second of
// its own within its minute instead, taken from its name, so it is the same
// in every process and after every deploy. The second is part of the schedule
// croner gets (./index.ts): there is no timer to stop, and a run never waits.
import type { Job } from "./types";

type Scheduled = Pick<Job, "name" | "onTheMinute" | "schedule">;

const SECONDS = 60;
/** Minute, hour, day, month and weekday. A sixth field, in front, is seconds. */
const MINUTE_FIELDS = 5;
const WHITESPACE = /\s+/;
/** Large primes keep the sum small enough to be exact, and well mixed. */
const HASH_FACTOR = 31;
const HASH_SIZE = 1_000_003;

/** How many seconds after the minute a job's scheduled runs start (0 to 59). */
export function startDelaySeconds(job: Scheduled): number {
	const fields = job.schedule.trim().split(WHITESPACE).length;
	if (job.onTheMinute || fields !== MINUTE_FIELDS) {
		return 0;
	}
	let hash = 0;
	for (const letter of job.name) {
		hash = (hash * HASH_FACTOR + (letter.codePointAt(0) ?? 0)) % HASH_SIZE;
	}
	return hash % SECONDS;
}

/** The schedule croner runs: the job's own one, at the job's second. */
export function spreadSchedule(job: Scheduled): string {
	const delay = startDelaySeconds(job);
	return delay === 0 ? job.schedule : `${delay} ${job.schedule.trim()}`;
}

/**
 * The slot of `Job.schedule` a tick of `spreadSchedule` belongs to. The run
 * lock and the catch-up (./catch-up.ts) know only those, on the minute.
 */
export const slotOfTick = (
	job: Scheduled,
	tick: Date | undefined
): Date | undefined =>
	tick && new Date(tick.getTime() - startDelaySeconds(job) * 1000);
