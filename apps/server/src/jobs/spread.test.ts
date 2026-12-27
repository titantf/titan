// Each job starts at a second of its own (./spread.ts, #2032).
import { describe, expect, test } from "bun:test";
import { Cron } from "croner";

import { slotOfTick, spreadSchedule, startDelaySeconds } from "./spread";

const MINUTE_MS = 60_000;
const job = (name: string, schedule = "*/10 * * * *") => ({ name, schedule });
const NAMES = Array.from({ length: 200 }, (_, i) => `test-job-${i}`);

/** The first tick of a schedule after `from`, without waiting for it. */
function tickAfter(schedule: string, from: Date): Date {
	const cron = new Cron(schedule, { paused: true, timezone: "UTC" });
	const next = cron.nextRun(from);
	cron.stop();
	if (!next) {
		throw new Error(`${schedule} never runs`);
	}
	return next;
}

describe("start delay", () => {
	test("the same name always gives the same delay, under a minute", () => {
		// Fixed: a new process or a deploy must not move a job.
		expect(startDelaySeconds(job("stats-snapshot"))).toBe(47);
		expect(startDelaySeconds(job("save-server-stat"))).toBe(18);
		for (const name of NAMES) {
			const delay = startDelaySeconds(job(name));
			expect(delay).toBe(startDelaySeconds(job(name, "5 4 * * 1")));
			expect(Number.isInteger(delay)).toBe(true);
			expect(delay).toBeGreaterThanOrEqual(0);
			expect(delay).toBeLessThan(60);
		}
	});

	test("jobs with one schedule are spread over the minute", () => {
		const delays = NAMES.map((name) => startDelaySeconds(job(name)));
		expect(new Set(delays).size).toBeGreaterThan(30);
	});

	test("a job on the minute and one with a seconds field start at once", () => {
		const exact = { ...job("stats-snapshot"), onTheMinute: true };
		expect(startDelaySeconds(exact)).toBe(0);
		expect(spreadSchedule(exact)).toBe("*/10 * * * *");
		const often = job("stats-snapshot", "*/15 * * * * *");
		expect(startDelaySeconds(often)).toBe(0);
		expect(spreadSchedule(often)).toBe("*/15 * * * * *");
	});

	test("the slot of a run stays the one of the job's own schedule", () => {
		const from = new Date("2026-12-27T23:58:30.000Z");
		for (const schedule of [
			"* * * * *",
			"*/10 * * * *",
			"14 0 * * *",
			"2-59/5 * * * *",
			"0 0 * * 1",
		]) {
			for (const name of NAMES.slice(0, 20)) {
				const one = job(name, schedule);
				const slot = tickAfter(schedule, from);
				// From the slot's own minute on, so a tick is never the one before.
				const tick = tickAfter(
					spreadSchedule(one),
					new Date(slot.getTime() - 1000)
				);
				expect(tick.getTime() - slot.getTime()).toBe(
					startDelaySeconds(one) * 1000
				);
				expect(slotOfTick(one, tick)).toEqual(slot);
				expect(slot.getTime() % MINUTE_MS).toBe(0);
			}
		}
		expect(slotOfTick(job("test-job"), undefined)).toBeUndefined();
	});
});
