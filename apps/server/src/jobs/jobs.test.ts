// Job registry + Mongo lock (runJob / acquireLock).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sleep } from "bun";
import { Cron } from "croner";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { JobRunModel, mongoose } = await import("@hype/db");
await import("../services");
const {
	jobStatuses,
	jobs,
	jobsRoutes,
	overdueJobs,
	OVERDUE_FACTOR,
	runJob,
	scheduleIntervalMs,
	scheduleSlot,
	stopJobs,
	summarizeResult,
} = await import("./index");
const { claimJobAlert, FAILURE_ALERT } = await import("./alert");
const { defineJob } = await import("./types");

beforeAll(async () => {
	await resetTestDatabase();
	await JobRunModel.init();
}, 30_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("registry", () => {
	test("job names are unique and every schedule is a valid cron", () => {
		const names = jobs.map((j) => j.name);
		expect(new Set(names).size).toBe(names.length);
		for (const job of jobs) {
			const cron = new Cron(job.schedule, { paused: true, timezone: "UTC" });
			expect(cron.nextRun()).toBeInstanceOf(Date);
			cron.stop();
		}
	});
});

describe("runJob", () => {
	test("only one concurrent run holds the lock", async () => {
		let release: () => void = () => undefined;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let started: () => void = () => undefined;
		const running = new Promise<void>((resolve) => {
			started = resolve;
		});
		let runs = 0;
		const job = defineJob({
			name: "test-lock",
			async run() {
				runs += 1;
				started();
				await gate;
				return "done";
			},
			schedule: "0 0 1 1 *",
		});
		const first = runJob(job, "manual");
		// The job body only runs once the lock is held.
		await running;
		expect(await runJob(job, "manual")).toEqual({
			ran: false,
			reason: "locked",
		});
		release();
		expect(await first).toMatchObject({
			ran: true,
			result: "done",
			status: "ok",
		});
		expect(runs).toBe(1);
		// The lock is released after the run.
		expect(await runJob(job, "manual")).toMatchObject({ ran: true });
		const doc = await JobRunModel.findOne({ name: job.name }).lean();
		expect(doc?.runCount).toBe(2);
		expect(doc?.lastStatus).toBe("ok");
	});

	test("a failing job records the error and frees the lock", async () => {
		const job = defineJob({
			name: "test-fail",
			run: () => Promise.reject(new Error("kaput")),
			schedule: "0 0 1 1 *",
		});
		expect(await runJob(job, "manual")).toMatchObject({
			error: "kaput",
			ran: true,
			status: "error",
		});
		const doc = await JobRunModel.findOne({ name: job.name }).lean();
		expect(doc?.lastStatus).toBe("error");
		expect(doc?.lastError).toBe("kaput");
		expect((doc?.lockedUntil?.getTime() ?? 0) <= Date.now()).toBe(true);
		expect(await runJob(job, "manual")).toMatchObject({ ran: true });
	});
});

describe("run telemetry, overdue detection and alerts", () => {
	test("a success records lastSuccessAt + duration and re-arms the failure alert", async () => {
		let calls = 0;
		const job = defineJob({
			name: "test-telemetry",
			run: () => {
				calls += 1;
				// The first run fails, every later one succeeds.
				return calls === 1
					? Promise.reject(new Error("first"))
					: Promise.resolve({ n: 3 });
			},
			schedule: "*/5 * * * *",
		});
		await runJob(job, "manual");
		// The failure claimed its alert window (shared by every replica).
		expect(await claimJobAlert(job.name, FAILURE_ALERT, Date.now())).toBe(true);
		expect(await claimJobAlert(job.name, FAILURE_ALERT, Date.now())).toBe(
			false
		);
		await runJob(job, "manual");
		const doc = await JobRunModel.findOne({ name: job.name }).lean();
		expect(doc?.lastSuccessAt).toBeInstanceOf(Date);
		expect(typeof doc?.lastDurationMs).toBe("number");
		expect(doc?.alerts?.failure).toBeUndefined();
		// Re-armed by the success.
		expect(await claimJobAlert(job.name, FAILURE_ALERT, Date.now())).toBe(true);
		// Another kind has its own window.
		expect(await claimJobAlert(job.name, "stuck-orders", Date.now())).toBe(
			true
		);
		expect(
			await claimJobAlert(job.name, "stuck-orders", Date.now() + 60_000)
		).toBe(false);
	});

	test("summarizeResult keeps small results and truncates big ones", () => {
		expect(summarizeResult({ expired: 1 })).toEqual({ expired: 1 });
		expect(summarizeResult(undefined)).toBeNull();
		expect(String(summarizeResult({ big: "x".repeat(2000) })).length).toBe(500);
	});

	test("scheduleIntervalMs", () => {
		expect(scheduleIntervalMs("*/5 * * * *")).toBe(5 * 60_000);
		expect(scheduleIntervalMs("0 0 * * 1")).toBe(7 * 24 * 3_600_000);
	});

	test("a job whose last success is older than 3 intervals is overdue", async () => {
		const job = jobs.find((j) => scheduleIntervalMs(j.schedule) === 120_000);
		expect(job).toBeDefined();
		const name = job?.name ?? "";
		const intervalMs = 120_000;
		const now = new Date();
		await JobRunModel.updateOne(
			{ name },
			{
				$set: {
					lastStatus: "ok",
					lastSuccessAt: new Date(now.getTime() - 60_000),
					lockedUntil: new Date(0),
				},
			},
			{ upsert: true }
		);
		expect(await overdueJobs(now)).not.toContain(name);
		const late = new Date(
			now.getTime() + Math.max(5 * 60_000, OVERDUE_FACTOR * intervalMs) + 1000
		);
		expect(await overdueJobs(late)).toContain(name);
		const status = (await jobStatuses(late)).find((j) => j.name === name);
		expect(status?.overdue).toBe(true);
		await JobRunModel.deleteOne({ name });
	});

	test("GET /api/jobs answers explicit DTOs (no _id, lock owner or lease)", async () => {
		const { Hono } = await import("hono");
		const app = new Hono()
			.use(async (c, next) => {
				c.set("user" as never, { role: "admin" } as never);
				await next();
			})
			.route("/api/jobs", jobsRoutes as never);
		const name = jobs[0]?.name ?? "";
		await JobRunModel.updateOne(
			{ name },
			{
				$set: {
					lastStatus: "ok",
					lockedBy: "host:1:abc",
					lockedUntil: new Date(0),
				},
			},
			{ upsert: true }
		);
		const res = await app.request("/api/jobs");
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			jobs: { name: string; run: unknown }[];
		};
		const withRun = body.jobs.find((j) => j.run);
		const text = JSON.stringify(body);
		expect(text).not.toContain('"_id"');
		expect(text).not.toContain("lockedBy");
		expect(text).not.toContain("lockedUntil");
		expect(withRun?.run).toMatchObject({ lastStatus: "ok", running: false });
		await JobRunModel.deleteOne({ name });
	});
});

describe("schedule slots", () => {
	test("scheduleSlot is the tick's scheduled time, also when the tick fires late", () => {
		const cron = new Cron("*/5 * * * *", { paused: true, timezone: "UTC" });
		expect(scheduleSlot(cron, new Date("2026-10-23T10:05:00.000Z"))).toEqual(
			new Date("2026-10-23T10:05:00.000Z")
		);
		expect(scheduleSlot(cron, new Date("2026-10-23T10:05:00.004Z"))).toEqual(
			new Date("2026-10-23T10:05:00.000Z")
		);
		expect(scheduleSlot(cron, new Date("2026-10-23T10:07:13.000Z"))).toEqual(
			new Date("2026-10-23T10:05:00.000Z")
		);
		cron.stop();
	});

	test("a slot already run (by any replica) is not run again", async () => {
		let runs = 0;
		const job = defineJob({
			name: "test-slot",
			run: () => {
				runs += 1;
				return Promise.resolve("ok");
			},
			schedule: "*/5 * * * *",
		});
		const slot = new Date("2026-10-23T10:05:00.000Z");
		expect(await runJob(job, "cron", { slot })).toMatchObject({ ran: true });
		// Another replica's late tick for the same slot: lock is free, slot is not.
		expect(await runJob(job, "cron", { slot })).toEqual({
			ran: false,
			reason: "locked",
		});
		expect(
			await runJob(job, "cron", { slot: new Date("2026-10-23T10:00:00.000Z") })
		).toEqual({ ran: false, reason: "locked" });
		// The next slot and manual runs still go through.
		expect(
			await runJob(job, "cron", { slot: new Date("2026-10-23T10:10:00.000Z") })
		).toMatchObject({ ran: true });
		expect(await runJob(job, "manual")).toMatchObject({ ran: true });
		expect(runs).toBe(3);
	});

	test("a running job keeps extending its lock", async () => {
		let release: () => void = () => undefined;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const job = defineJob({
			name: "test-heartbeat",
			async run() {
				await gate;
			},
			schedule: "0 0 1 1 *",
			timeoutMs: 2000,
		});
		const run = runJob(job, "manual");
		await sleep(100);
		const first = await JobRunModel.findOne({ name: job.name }).lean();
		await sleep(1300);
		const later = await JobRunModel.findOne({ name: job.name }).lean();
		expect(later?.lockedUntil?.getTime() ?? 0).toBeGreaterThan(
			first?.lockedUntil?.getTime() ?? 0
		);
		release();
		expect(await run).toMatchObject({ ran: true, status: "ok" });
	});
});

// Last: stopJobs() puts this module's runner in the draining state.
describe("stopJobs (graceful shutdown)", () => {
	test("aborts running jobs, releases their locks and refuses new runs", async () => {
		let started: () => void = () => undefined;
		const running = new Promise<void>((resolve) => {
			started = resolve;
		});
		const polite = defineJob({
			name: "test-shutdown-polite",
			run: (ctx) =>
				new Promise((_resolve, reject) => {
					started();
					ctx.signal.addEventListener("abort", () =>
						reject(new Error("aborted"))
					);
				}),
			schedule: "0 0 1 1 *",
		});
		const stubborn = defineJob({
			name: "test-shutdown-stubborn",
			run: () => new Promise(() => undefined),
			schedule: "0 0 1 1 *",
		});
		const politeRun = runJob(polite, "manual");
		await running;
		runJob(stubborn, "manual");
		await sleep(100);

		await stopJobs({ graceMs: 300 });

		expect(await politeRun).toMatchObject({
			ran: true,
			status: "interrupted",
		});
		for (const name of [polite.name, stubborn.name]) {
			// biome-ignore lint/performance/noAwaitInLoops: two lookups
			const doc = await JobRunModel.findOne({ name }).lean();
			expect(doc?.lastStatus).toBe("interrupted");
			expect((doc?.lockedUntil?.getTime() ?? 0) <= Date.now()).toBe(true);
		}
		expect(await runJob(polite, "manual")).toEqual({
			ran: false,
			reason: "draining",
		});
	});
});
