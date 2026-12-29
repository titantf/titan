// A run that is still busy at its time limit (#2597): most jobs then just
// return early, which is no success. Only a job that works until its limit on
// purpose (`Job.untilLimit`) says it is.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sleep } from "bun";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { DelayedJobModel, JobRunModel, mongoose } = await import("@hype/db");
await import("../services");
const { jobs, runJob } = await import("./index");
const { startDispatcher } = await import("./queue/dispatcher");
const { scheduleJobs } = await import("./queue/store");
const { queueRows } = await import("./test-helpers");
const { defineJob } = await import("./types");

beforeAll(async () => {
	await resetTestDatabase();
	await JobRunModel.init();
	await DelayedJobModel.init();
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

/** Works until its signal stops it, then returns what it did so far. */
const busyJob = (name: string, untilLimit = false) =>
	defineJob({
		name,
		async run({ signal }) {
			while (!signal.aborted) {
				// biome-ignore lint/performance/noAwaitInLoops: one piece of work after the other
				await sleep(5);
			}
			return { done: 1 };
		},
		schedule: "0 0 * * *",
		timeoutMs: 50,
		untilLimit,
	});

describe("a run past its time limit", () => {
	test("has failed, also when the job returns", async () => {
		const job = busyJob("test-limit");
		const lastSuccessAt = new Date(Date.now() - 86_400_000);
		await JobRunModel.create({ lastSuccessAt, name: job.name });
		expect(await runJob(job, "cron")).toMatchObject({
			ran: true,
			status: "error",
		});
		const row = await JobRunModel.findOne({ name: job.name }).lean();
		expect(row?.lastStatus).toBe("error");
		expect(row?.lastError).toBeTruthy();
		expect(row?.lastSuccessAt).toEqual(lastSuccessAt);
	});

	test("is a success for a job that works until its limit on purpose", async () => {
		const job = busyJob("test-limit-on-purpose", true);
		expect(await runJob(job, "cron")).toMatchObject({
			ran: true,
			result: { done: 1 },
			status: "ok",
		});
		const row = await JobRunModel.findOne({ name: job.name }).lean();
		expect(row?.lastStatus).toBe("ok");
		expect(row?.lastSuccessAt).toBeInstanceOf(Date);
	});

	test("from the queue: the planned run is kept and tried again", async () => {
		const late = busyJob("test-limit-queued");
		const onPurpose = busyJob("test-limit-queued-on-purpose", true);
		const runAt = new Date(Date.now() - 1000);
		await scheduleJobs([
			{ key: "a", name: late.name, runAt },
			{ key: "a", name: onPurpose.name, runAt },
		]);
		const dispatcher = startDispatcher({
			resolve: (name) => [late, onPurpose].find((job) => job.name === name),
		});
		await dispatcher.idle();
		await dispatcher.stop();
		const [kept] = await queueRows(late.name);
		expect(kept?.attempts).toBe(1);
		expect(kept?.lastError).toBeTruthy();
		expect(kept?.lockedUntil.getTime()).toBeGreaterThan(Date.now());
		expect(await queueRows(onPurpose.name)).toEqual([]);
	});

	test("only jobs whose next run goes on where this one stopped are a success", () => {
		expect(
			jobs
				.filter((job) => job.untilLimit)
				.map((job) => job.name)
				.sort()
		).toEqual(["email-news", "post-bells", "vote-notices"]);
	});
});
