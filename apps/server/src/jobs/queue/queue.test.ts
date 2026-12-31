// Delayed job queue (store + dispatcher) against the local replica set.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

/** Keys of the scripted two-dispatcher test's first 40 rows (p0 to p39). */
const P_KEY_RE = /^p/;

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { DeadJobModel, DelayedJobModel, JobRunModel, mongoose } = await import(
	"@hype/db"
);
await import("../../services");
const store = await import("./store");
const {
	QUEUE_MAX_ATTEMPTS,
	QUEUE_RETRY_BASE_MS,
	QUEUE_UNKNOWN_KEEP_MS,
	retryDelayMs,
	startDispatcher,
} = await import("./dispatcher");
const { runJob } = await import("../runner");
const { defineJob } = await import("../types");
const { until } = await import("../test-helpers");

type Job = import("../types").Job;
type RunResult = import("../runner").JobRunResult;

beforeAll(async () => {
	await resetTestDatabase();
	await DelayedJobModel.init();
	await DeadJobModel.init();
	await JobRunModel.init();
}, 60_000);

beforeEach(async () => {
	await DelayedJobModel.deleteMany({});
	await DeadJobModel.deleteMany({});
	await JobRunModel.deleteMany({});
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const ok = (): RunResult => ({
	durationMs: 1,
	ran: true,
	result: null,
	status: "ok",
});
const past = (ms = 1000) => new Date(Date.now() - ms);
const testJob = (name: string, run: Job["run"] = async () => null) =>
	defineJob({ name, run, schedule: "0 0 1 1 *" });

describe("store", () => {
	test("scheduling is idempotent per (name, key); a second schedule moves runAt", async () => {
		const first = new Date(Date.now() + 60_000);
		const second = new Date(Date.now() + 120_000);
		await store.scheduleJobs([{ key: "g1", name: "a", runAt: first }]);
		await Promise.all([
			store.scheduleJobs([{ key: "g1", name: "a", runAt: second }]),
			store.scheduleJobs([{ key: "g1", name: "a", runAt: second }]),
		]);
		const rows = await DelayedJobModel.find({ key: "g1", name: "a" }).lean();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.runAt).toEqual(second);
		expect(rows[0]?.attempts).toBe(0);
		await store.cancelJobs([{ key: "g1", name: "a" }]);
		expect(await DelayedJobModel.countDocuments({})).toBe(0);
	});

	test("concurrent first schedules of one row create it once", async () => {
		const runAt = new Date(Date.now() + 60_000);
		await Promise.all(
			Array.from({ length: 8 }, () =>
				store.scheduleJobs([{ key: "race", name: "a", runAt }])
			)
		);
		expect(await DelayedJobModel.countDocuments({ key: "race" })).toBe(1);
	});

	test("a trigger never postpones a pending row, but re-arms a claimed one", async () => {
		const soon = new Date(Date.now() + 1000);
		const later = new Date(Date.now() + 5000);
		await store.triggerJobs([{ key: "event", name: "t", runAt: soon }]);
		await store.triggerJobs([{ key: "event", name: "t", runAt: later }]);
		let row = await DelayedJobModel.findOne({ name: "t" }).lean();
		expect(row?.runAt).toEqual(soon);
		expect(row?.attempts).toBe(0);
		expect(row?.lockedUntil).toEqual(new Date(0));
		expect(row?.createdAt).toBeInstanceOf(Date);

		await DelayedJobModel.updateOne({ name: "t" }, { $set: { runAt: past() } });
		const claimed = await store.claimDue("t", "tok", new Date(), 60_000);
		expect(claimed).toHaveLength(1);
		await store.triggerJobs([{ key: "event", name: "t", runAt: later }]);
		row = await DelayedJobModel.findOne({ name: "t" }).lean();
		expect(row?.runAt).toEqual(later);
		// The run ends: the row was re-armed, so it is released, not deleted.
		await store.completeClaim("tok", claimed);
		row = await DelayedJobModel.findOne({ name: "t" }).lean();
		expect(row?.lockedBy).toBeUndefined();
		expect(row?.runAt).toEqual(later);
		expect(row?.lockedUntil).toEqual(new Date(0));
	});

	test("two claimers never claim the same row", async () => {
		await store.scheduleJobs(
			Array.from({ length: 50 }, (_, i) => ({
				key: `k${i}`,
				name: "c",
				runAt: past(),
			}))
		);
		const now = new Date();
		const [a, b] = await Promise.all([
			store.claimDue("c", "A", now, 60_000),
			store.claimDue("c", "B", now, 60_000),
		]);
		const keysA = new Set(a.map((r) => r.key));
		expect(a.length + b.length).toBe(50);
		expect(b.filter((r) => keysA.has(r.key))).toHaveLength(0);
		// Claimed rows are not due for anyone else until the lease ends.
		expect(await store.nextDueName(new Date(), [])).toBeNull();
	});
});

describe("dispatcher", () => {
	test("runs due rows once and deletes them; future rows wait", async () => {
		const runs: string[] = [];
		await store.scheduleJobs([
			{ key: "1", name: "d1", runAt: past() },
			{ key: "2", name: "d1", runAt: past() },
			{ key: "3", name: "d1", runAt: new Date(Date.now() + 60_000) },
		]);
		const dispatcher = startDispatcher({
			resolve: (name) => testJob(name),
			run: (job) => {
				runs.push(job.name);
				return Promise.resolve(ok());
			},
		});
		await until(async () => (await DelayedJobModel.countDocuments({})) === 1);
		await dispatcher.idle();
		await dispatcher.stop();
		// One run covers every due row of the job (it is a sweep).
		expect(runs).toEqual(["d1"]);
		expect((await DelayedJobModel.findOne({}).lean())?.key).toBe("3");
	});

	test("two dispatchers: every row claimed once, the job never runs twice at a time", async () => {
		// Scripted step by step (a gate holds the first run open), so the
		// claims and the run count do not depend on how fast the machine is.
		let active = 0;
		let overlap = 0;
		const runs: string[] = [];
		let release: () => void = () => undefined;
		const gate = new Promise<void>((resolve) => {
			release = () => resolve();
		});
		// One Job object per dispatcher, same name (so the same JobRun lock):
		// each run records which dispatcher started it.
		const pairJob = (by: string) =>
			testJob("pair", async () => {
				active += 1;
				overlap = Math.max(overlap, active);
				runs.push(by);
				await gate;
				active -= 1;
			});
		const tried: RunResult[] = [];
		await store.scheduleJobs(
			Array.from({ length: 40 }, (_, i) => ({
				key: `p${i}`,
				name: "pair",
				runAt: past(),
			}))
		);

		// One claims all 40 rows under one token and runs once for all of them,
		// holding the JobRun lock until the gate opens.
		const one = startDispatcher({
			busyRetryMs: 50,
			resolve: () => pairJob("one"),
		});
		await until(() => runs.length === 1);
		const held = await DelayedJobModel.find({ name: "pair" }).lean();
		const holder = held[0]?.lockedBy;
		expect(held).toHaveLength(40);
		expect(holder).toBeString();
		expect(held.every((r) => r.lockedBy === holder)).toBe(true);

		// Ten more rows fall due meanwhile. One skips the job it is running;
		// two claims them, finds the JobRun lock busy and hands them back
		// without counting the attempt, then tries again 50 ms later.
		await store.scheduleJobs(
			Array.from({ length: 10 }, (_, i) => ({
				key: `q${i}`,
				name: "pair",
				runAt: past(),
			}))
		);
		const two = startDispatcher({
			busyRetryMs: 50,
			resolve: () => pairJob("two"),
			run: async (job) => {
				const result = await runJob(job, "queue");
				tried.push(result);
				return result;
			},
		});
		await until(() => tried.length >= 2);
		expect(tried.every((r) => !r.ran && r.reason === "locked")).toBe(true);
		const rows = await DelayedJobModel.find({ name: "pair" }).lean();
		const first = rows.filter((r) => r.key.startsWith("p"));
		const second = rows.filter((r) => r.key.startsWith("q"));
		// Two never took one's rows, one never took the new ones.
		expect(first).toHaveLength(40);
		expect(first.every((r) => r.lockedBy === holder)).toBe(true);
		expect(second).toHaveLength(10);
		expect(second.some((r) => r.lockedBy === holder)).toBe(false);
		// A busy hand-back does not count: after two claims at most 1, not 2.
		expect(second.every((r) => r.attempts <= 1)).toBe(true);
		expect(runs).toEqual(["one"]);

		// One stops looking for work, then its run ends: it settles exactly
		// its own 40 rows.
		const stopping = one.stop();
		release();
		await stopping;
		expect(await DelayedJobModel.countDocuments({ key: P_KEY_RE })).toBe(0);

		// Two's next try gets the lock and covers all ten rows in one run.
		await until(async () => (await DelayedJobModel.countDocuments({})) === 0);
		await two.idle();
		await two.stop();
		expect(overlap).toBe(1);
		expect(runs).toEqual(["one", "two"]);
		expect(tried.filter((r) => r.ran)).toHaveLength(1);
		expect(tried.at(-1)).toMatchObject({ ran: true, status: "ok" });
	});

	test("two dispatchers started together: runs never overlap and every row is settled", async () => {
		// Both claim at the same moment, so how the rows split between their
		// claims (and how a busy dispatcher's handed-back rows split again
		// when both wake at the end of the same wait) is up to the scheduler.
		// Each split adds one more run after the others, so the run count is
		// not fixed here (the scripted test above pins it). What must hold
		// is measured directly: no two runs of the job are ever in progress
		// together, and every row is settled.
		let active = 0;
		let overlap = 0;
		let runs = 0;
		const job = testJob("pair", async () => {
			active += 1;
			overlap = Math.max(overlap, active);
			runs += 1;
			await new Promise((resolve) => setTimeout(resolve, 100));
			active -= 1;
		});
		await store.scheduleJobs(
			Array.from({ length: 40 }, (_, i) => ({
				key: `p${i}`,
				name: job.name,
				runAt: past(),
			}))
		);
		const options = { busyRetryMs: 50, resolve: () => job };
		const one = startDispatcher(options);
		const two = startDispatcher(options);
		await until(async () => (await DelayedJobModel.countDocuments({})) === 0);
		await Promise.all([one.idle(), two.idle()]);
		await Promise.all([one.stop(), two.stop()]);
		expect(overlap).toBe(1);
		expect(active).toBe(0);
		expect(runs).toBeGreaterThanOrEqual(1);
	});

	test("a failed run retries with back-off, then dead-letters the row after the last attempt", async () => {
		await store.scheduleJobs([{ key: "f", name: "fail", runAt: past() }]);
		const dispatcher = startDispatcher({
			resolve: (name) => testJob(name),
			run: () =>
				Promise.resolve({
					durationMs: 1,
					error: "boom",
					ran: true,
					status: "error",
				}),
		});
		await until(async () =>
			Boolean(await DelayedJobModel.findOne({ lastError: "boom" }).lean())
		);
		await dispatcher.idle();
		await dispatcher.stop();
		const row = await DelayedJobModel.findOne({ name: "fail" }).lean();
		expect(row?.attempts).toBe(1);
		expect(row?.lockedBy).toBeUndefined();
		const wait = (row?.lockedUntil?.getTime() ?? 0) - Date.now();
		expect(wait).toBeGreaterThan(QUEUE_RETRY_BASE_MS - 2000);
		expect(retryDelayMs(1)).toBe(QUEUE_RETRY_BASE_MS);
		expect(retryDelayMs(3)).toBe(4 * QUEUE_RETRY_BASE_MS);

		// The last allowed attempt fails too: the row moves to the dead letters.
		await DelayedJobModel.updateOne(
			{ name: "fail" },
			{ $set: { attempts: QUEUE_MAX_ATTEMPTS - 1, lockedUntil: new Date(0) } }
		);
		const again = startDispatcher({
			resolve: (name) => testJob(name),
			run: () =>
				Promise.resolve({
					durationMs: 1,
					error: "boom",
					ran: true,
					status: "error",
				}),
		});
		await until(async () => (await DelayedJobModel.countDocuments({})) === 0);
		await again.idle();
		await again.stop();
		const dead = await DeadJobModel.find({ name: "fail" }).lean();
		expect(dead).toHaveLength(1);
		expect(dead[0]?.key).toBe("f");
		expect(dead[0]?.attempts).toBe(QUEUE_MAX_ATTEMPTS);
		expect(dead[0]?.deaths).toBe(1);
		expect(dead[0]?.lastError).toBe("boom");
		expect((await store.deadCounts()).get("fail")).toBe(1);
	});

	test("a busy job lock hands the rows back without counting the attempt", async () => {
		let calls = 0;
		await store.scheduleJobs([{ key: "b", name: "busy", runAt: past() }]);
		const dispatcher = startDispatcher({
			busyRetryMs: 200,
			resolve: (name) => testJob(name),
			run: () => {
				calls += 1;
				return Promise.resolve(
					calls === 1 ? { ran: false, reason: "locked" as const } : ok()
				);
			},
		});
		await until(async () => calls >= 1);
		await dispatcher.idle();
		const row = await DelayedJobModel.findOne({ name: "busy" }).lean();
		if (row) {
			expect(row.attempts).toBe(0);
		}
		await until(async () => (await DelayedJobModel.countDocuments({})) === 0);
		await dispatcher.idle();
		await dispatcher.stop();
		expect(calls).toBe(2);
	});

	test("a row re-armed while its run is in progress runs again", async () => {
		let runs = 0;
		await store.scheduleJobs([{ key: "r", name: "rearm", runAt: past() }]);
		const dispatcher = startDispatcher({
			resolve: (name) => testJob(name),
			run: async () => {
				runs += 1;
				if (runs === 1) {
					await store.scheduleJobs([
						{ key: "r", name: "rearm", runAt: new Date(Date.now() + 200) },
					]);
				}
				return ok();
			},
		});
		await until(() => runs >= 2);
		await until(async () => (await DelayedJobModel.countDocuments({})) === 0);
		await dispatcher.idle();
		await dispatcher.stop();
		expect(runs).toBe(2);
	});

	test("restart recovery: rows survive, a dead dispatcher's claim is taken over after its lease", async () => {
		await store.scheduleJobs([
			{ key: "x", name: "crash", runAt: past() },
			{ key: "y", name: "idle", runAt: past() },
		]);
		// A scheduler claimed "crash" and died (lease 300 ms, never settled).
		expect(
			await store.claimDue("crash", "dead:1", new Date(), 300)
		).toHaveLength(1);
		const ran: string[] = [];
		const dispatcher = startDispatcher({
			resolve: (name) => testJob(name),
			run: (job) => {
				ran.push(job.name);
				return Promise.resolve(ok());
			},
		});
		await until(async () => (await DelayedJobModel.countDocuments({})) === 0);
		await dispatcher.idle();
		await dispatcher.stop();
		expect(ran.sort()).toEqual(["crash", "idle"]);
	});

	test("rows of an unknown job stay for a newer version, and go once they are old", async () => {
		await store.scheduleJobs([
			{ key: "z", name: "gone", runAt: past(QUEUE_UNKNOWN_KEEP_MS + 60_000) },
			{ key: "z", name: "newer", runAt: past() },
		]);
		const asked: string[] = [];
		const dispatcher = startDispatcher({
			resolve: (name) => {
				asked.push(name);
			},
		});
		await until(async () => (await DelayedJobModel.countDocuments({})) === 1);
		// A row nobody runs here must not wake the dispatcher again and again.
		await new Promise((resolve) => setTimeout(resolve, 100));
		await dispatcher.idle();
		await dispatcher.stop();
		expect(asked).toEqual(["gone", "newer"]);
		const [row, ...others] = await DelayedJobModel.find({}).lean();
		expect(others).toEqual([]);
		expect(row?.name).toBe("newer");
		expect(row?.attempts).toBe(0);
	});

	test("wake() runs a row scheduled after the dispatcher went to sleep", async () => {
		const ran: string[] = [];
		const dispatcher = startDispatcher({
			resolve: (name) => testJob(name),
			run: (job) => {
				ran.push(job.name);
				return Promise.resolve(ok());
			},
		});
		await dispatcher.idle();
		const runAt = new Date(Date.now() + 150);
		await store.scheduleJobs([{ key: "w", name: "woken", runAt }]);
		dispatcher.wake(runAt);
		await until(() => ran.length === 1, 3000);
		expect(Date.now()).toBeGreaterThanOrEqual(runAt.getTime());
		await dispatcher.idle();
		await dispatcher.stop();
	});

	test("the default runner takes the JobRun lock (trigger queue)", async () => {
		let runs = 0;
		const job = testJob("locked-run", () => {
			runs += 1;
			return Promise.resolve("done");
		});
		await store.scheduleJobs([{ key: "l", name: job.name, runAt: past() }]);
		const dispatcher = startDispatcher({ resolve: () => job });
		await until(async () => (await DelayedJobModel.countDocuments({})) === 0);
		await dispatcher.idle();
		await dispatcher.stop();
		expect(runs).toBe(1);
		const lock = await JobRunModel.findOne({ name: job.name }).lean();
		expect(lock?.lastStatus).toBe("ok");
		// A manual run through the same lock still works afterwards.
		expect(await runJob(job, "manual")).toMatchObject({ ran: true });
	});

	test("queue summaries count pending and retrying rows per job", async () => {
		await store.scheduleJobs([
			{ key: "1", name: "s", runAt: new Date(Date.now() + 1000) },
			{ key: "2", name: "s", runAt: new Date(Date.now() + 2000) },
		]);
		await DelayedJobModel.updateOne({ key: "2" }, { $set: { lastError: "x" } });
		const summary = (await store.queueSummaries()).get("s");
		expect(summary?.pending).toBe(2);
		expect(summary?.retrying).toBe(1);
		expect(summary?.nextRunAt?.getTime()).toBeLessThan(Date.now() + 1500);
	});
});
