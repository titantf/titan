// Runs a shutdown cut off, run again for the same slot (`Job.resume`). Not
// while draining: jobs.test.ts, whose last tests shut the runner down.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { JobRunModel, mongoose } = await import("@hype/db");
await import("../services");
const { jobs, resumeRuns, runJob, scheduleIntervalMs } = await import(
	"./index"
);
const { defineJob } = await import("./types");

const MINUTE_MS = 60_000;

beforeAll(async () => {
	await resetTestDatabase();
	await JobRunModel.init();
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

/** A daily job that counts its runs. */
function countingJob(
	name: string,
	{ fails = false, resume = true }: { fails?: boolean; resume?: boolean } = {}
) {
	const seen = { runs: 0 };
	const job = defineJob({
		name,
		resume,
		run: () => {
			seen.runs += 1;
			return fails ? Promise.reject(new Error("kaput")) : Promise.resolve("ok");
		},
		schedule: "0 0 * * *",
	});
	return { job, seen };
}

/** The row a shutdown leaves behind; returns the slot of the run. */
async function cutOffRun(
	name: string,
	{ endedMinutes = 5, slotMinutes = 10 } = {}
): Promise<Date> {
	const lastSlot = new Date(Date.now() - slotMinutes * MINUTE_MS);
	await JobRunModel.create({
		lastFinishedAt: new Date(Date.now() - endedMinutes * MINUTE_MS),
		lastSlot,
		lastStatus: "interrupted",
		name,
	});
	return lastSlot;
}

describe("resumeRuns", () => {
	test("a cut-off run is run again once, for the same slot", async () => {
		const { job, seen } = countingJob("test-resume");
		const slot = await cutOffRun(job.name);
		// The tick of the slot itself does not run it again.
		expect(await runJob(job, "cron", { slot })).toEqual({
			ran: false,
			reason: "locked",
		});
		expect(await resumeRuns([job])).toMatchObject([
			{ ran: true, status: "ok" },
		]);
		expect(await resumeRuns([job])).toEqual([]);
		expect(seen.runs).toBe(1);
		const doc = await JobRunModel.findOne({ name: job.name }).lean();
		expect(doc?.lastStatus).toBe("ok");
		expect(doc?.lastSlot).toEqual(slot);
	});

	test("a job without `resume` waits for its next slot", async () => {
		const { job, seen } = countingJob("test-resume-off", { resume: false });
		await cutOffRun(job.name);
		expect(await resumeRuns([job])).toEqual([]);
		expect(seen.runs).toBe(0);
	});

	test("of two instances that look at once, one runs it", async () => {
		const { job, seen } = countingJob("test-resume-race");
		await cutOffRun(job.name);
		// Both have seen the cut-off run and go for its lock.
		const results = await Promise.all([
			runJob(job, "cron", { resume: true }),
			runJob(job, "cron", { resume: true }),
		]);
		expect(results.filter((result) => result.ran)).toHaveLength(1);
		expect(seen.runs).toBe(1);
	});

	test("nothing is resumed after a newer slot ran", async () => {
		const { job, seen } = countingJob("test-resume-newer");
		await cutOffRun(job.name);
		expect(await runJob(job, "cron", { slot: new Date() })).toMatchObject({
			ran: true,
		});
		expect(await resumeRuns([job])).toEqual([]);
		expect(await runJob(job, "cron", { resume: true })).toEqual({
			ran: false,
			reason: "locked",
		});
		expect(seen.runs).toBe(1);
	});

	test("a resumed run that fails is not repeated", async () => {
		const { job, seen } = countingJob("test-resume-fails", { fails: true });
		await cutOffRun(job.name);
		expect(await resumeRuns([job])).toMatchObject([
			{ ran: true, status: "error" },
		]);
		expect(await resumeRuns([job])).toEqual([]);
		expect(seen.runs).toBe(1);
	});

	test("waits until the old process is gone, and gives up 2 hours after the slot", async () => {
		const fresh = countingJob("test-resume-fresh");
		await cutOffRun(fresh.job.name, { endedMinutes: 0 });
		const old = countingJob("test-resume-old");
		await cutOffRun(old.job.name, { slotMinutes: 121 });
		expect(await resumeRuns([fresh.job, old.job])).toEqual([]);
		expect(fresh.seen.runs + old.seen.runs).toBe(0);
	});

	test("only jobs that run every 6 hours or more rarely are resumed", () => {
		const resumable = jobs.filter((job) => job.resume);
		expect(resumable.length).toBeGreaterThan(0);
		for (const job of resumable) {
			expect(scheduleIntervalMs(job.schedule)).toBeGreaterThanOrEqual(
				6 * 60 * MINUTE_MS
			);
		}
	});
});
