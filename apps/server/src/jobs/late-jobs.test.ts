// Staff hear of a job that stopped running (#2420): late-jobs.ts.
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
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;

const { JobRunModel, mongoose } = await import("@hype/db");
const { lateMessage, lateSince, watchLateJobs } = await import("./late-jobs");
const { runJob } = await import("./runner");
const { defineJob } = await import("./types");

const NOW = new Date("2026-12-26T12:00:00Z");
const UP = 60 * 60_000;
const job = (name: string, schedule: string) =>
	defineJob({ name, run: () => Promise.resolve(null), schedule });

const JOBS = [
	job("test-late-minutes", "*/5 * * * *"),
	job("test-late-daily", "0 0 * * *"),
	job("test-late-weekly", "0 0 * * 1"),
];

const TEST_JOB = /^test-late-/;

/** Every job finished at the given time, else just now. */
const finished = async (
	at: Record<string, Date> = {},
	lastStatus: "error" | "interrupted" = "interrupted"
) => {
	await JobRunModel.deleteMany({ name: TEST_JOB });
	await JobRunModel.create(
		JOBS.map(({ name }) => ({
			lastStatus: at[name] ? lastStatus : ("ok" as const),
			lastSuccessAt: at[name] ?? NOW,
			name,
		}))
	);
};

const watch = async (now = NOW, sent = true, upMs = UP) => {
	const messages: string[] = [];
	const result = await watchLateJobs(JOBS, {
		now,
		send: (alert) => {
			messages.push(alert.staff);
			return Promise.resolve(sent);
		},
		upMs,
	});
	return { ...result, messages };
};

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await JobRunModel.init();
}, 120_000);

beforeEach(async () => {
	await finished();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("when a job is late", () => {
	const late = (schedule: string, last: string, now: string) =>
		lateSince(schedule, new Date(last), new Date(now))?.toISOString() ?? null;

	test("a job of every few minutes gets 90 minutes", () => {
		const at = "2026-12-26T10:00:30Z";
		expect(late("*/5 * * * *", at, "2026-12-26T11:34:00Z")).toBeNull();
		expect(late("*/5 * * * *", at, "2026-12-26T11:36:00Z")).toBe(
			"2026-12-26T10:05:00.000Z"
		);
	});

	test("a daily and a weekly job get 6 hours after they were due", () => {
		const at = "2026-12-21T00:01:00Z";
		expect(late("0 0 * * *", at, "2026-12-22T05:59:00Z")).toBeNull();
		expect(late("0 0 * * *", at, "2026-12-22T06:01:00Z")).toBe(
			"2026-12-22T00:00:00.000Z"
		);
		expect(late("0 0 * * 1", at, "2026-12-27T23:00:00Z")).toBeNull();
		expect(late("0 0 * * 1", at, "2026-12-28T06:01:00Z")).toBe(
			"2026-12-28T00:00:00.000Z"
		);
	});

	test("a job of one season is not late outside it", () => {
		const at = "2026-02-28T23:55:10Z";
		expect(late("*/5 * * 2 *", at, "2026-12-26T12:00:00Z")).toBeNull();
	});
});

describe("telling staff", () => {
	test("nothing while every job finishes", async () => {
		expect(await watch()).toEqual({ late: [], messages: [], told: 0 });
	});

	test("late jobs are one message, once a day, and again after they worked", async () => {
		const stopped = {
			"test-late-daily": new Date("2026-12-24T00:01:00Z"),
			"test-late-minutes": new Date("2026-12-26T06:00:30Z"),
		};
		await finished(stopped);
		const first = await watch();
		expect(first.told).toBe(2);
		expect(first.messages).toHaveLength(1);
		expect(first.messages[0]).toContain(
			"test-late-daily (due 25 Dec 00:00 UTC)"
		);
		expect(first.messages[0]).toContain(
			"test-late-minutes (due 26 Dec 06:05 UTC)"
		);
		expect((await watch(new Date(NOW.getTime() + 10 * 60_000))).told).toBe(0);

		// The daily one works again, then stops again within the day.
		const daily = { name: "test-late-daily" };
		await JobRunModel.updateOne(daily, { $set: { lastSuccessAt: NOW } });
		expect((await watch()).told).toBe(0);
		await JobRunModel.updateOne(daily, {
			$set: { lastSuccessAt: stopped["test-late-daily"] },
		});
		const again = await watch();
		expect(again.told).toBe(1);
		expect(again.messages[0]).toContain("test-late-daily");
		expect(again.messages[0]).not.toContain("test-late-minutes");
	});

	test("a failing job keeps its own alert and gets no second one", async () => {
		await finished(
			{ "test-late-daily": new Date("2026-12-24T00:01:00Z") },
			"error"
		);
		expect(await watch()).toEqual({ late: [], messages: [], told: 0 });
	});

	test("nor while its next run is under way (#2918)", async () => {
		const name = "test-late-daily";
		await finished({ [name]: new Date(Date.now() - 3 * 24 * 60 * 60_000) });
		const look = async (now = new Date()) => {
			const { late } = await watchLateJobs([job(name, "0 0 * * *")], {
				now,
				send: () => Promise.resolve(true),
				upMs: UP,
			});
			return late;
		};
		const run = (body: () => Promise<unknown>) =>
			runJob(defineJob({ name, run: body, schedule: "0 0 * * *" }), "manual");

		// The last run was cut off: the job is late, also while it runs again.
		let seen: string[][] = [];
		await run(async () => {
			seen.push(await look());
			throw new Error("GitHub said no");
		});
		expect(seen).toEqual([[name]]);
		expect(await look()).toEqual([]);

		// The last run failed: the next one is late only past its time limit.
		seen = [];
		await run(async () => {
			seen.push(await look());
			seen.push(await look(new Date(Date.now() + 9 * 60_000)));
			seen.push(await look(new Date(Date.now() + 11 * 60_000)));
		});
		expect(seen).toEqual([[], [], [name]]);
		expect(await look()).toEqual([]);

		// Cut off after a failed run: nobody was told about that one.
		const at = new Date();
		await JobRunModel.updateOne(
			{ name },
			{
				$set: {
					lastErrorAt: new Date(at.getTime() - 60_000),
					lastFinishedAt: at,
					lastRunAt: at,
					lastStatus: "running",
					lastSuccessAt: new Date(at.getTime() - 3 * 24 * 60 * 60_000),
				},
			}
		);
		expect(await look()).toEqual([name]);
	});

	test("not in the first minutes after a release", async () => {
		await finished({ "test-late-daily": new Date("2026-12-24T00:01:00Z") });
		expect((await watch(NOW, true, 60_000)).messages).toEqual([]);
		expect((await watch()).told).toBe(1);
	});

	/** A daily job last ran at 00:10 on 26 Dec; what staff hear at `now`. */
	const moved = async (schedule: string, now: string, upMs = UP) => {
		const messages: string[] = [];
		await watchLateJobs([job("test-late-daily", schedule)], {
			now: new Date(now),
			send: (alert) => {
				messages.push(alert.staff);
				return Promise.resolve(true);
			},
			upMs,
		});
		return messages;
	};

	test("nothing when a job moves to a later time (#2877)", async () => {
		await finished({ "test-late-daily": new Date("2026-12-26T00:10:27Z") });
		expect(await moved("10 0 * * *", "2026-12-26T12:00:00Z")).toEqual([]);
		// Released at 21:57 with 00:14: that time was not missed today.
		expect(await moved("14 0 * * *", "2026-12-26T22:57:00Z")).toEqual([]);
		expect(await moved("14 0 * * *", "2026-12-27T06:13:00Z")).toEqual([]);
		// It does not run at its new time either: as fast as any other job.
		const [message] = await moved("14 0 * * *", "2026-12-27T06:15:00Z");
		expect(message).toContain("test-late-daily (due 27 Dec 00:14 UTC)");
	});

	test("nor when its next run is almost two days after the last", async () => {
		await finished({ "test-late-daily": new Date("2026-12-26T00:10:27Z") });
		expect(await moved("10 0 * * *", "2026-12-26T12:00:00Z")).toEqual([]);
		// Released at 23:30 with 23:00.
		const first = 20 * 60_000;
		expect(await moved("0 23 * * *", "2026-12-26T23:50:00Z", first)).toEqual(
			[]
		);
		expect(await moved("0 23 * * *", "2026-12-27T22:50:00Z")).toEqual([]);
		const [message] = await moved("0 23 * * *", "2026-12-28T05:01:00Z");
		expect(message).toContain("test-late-daily (due 27 Dec 23:00 UTC)");
	});

	test("a message that was not sent is tried again", async () => {
		await finished({ "test-late-daily": new Date("2026-12-24T00:01:00Z") });
		expect((await watch(NOW, false)).told).toBe(0);
		expect((await watch()).told).toBe(1);
	});

	test("more than ten names end in a number", () => {
		const many = Array.from({ length: 12 }, (_, i) => ({
			due: NOW,
			name: `job-${i}`,
		}));
		const message = lateMessage(many);
		expect(message).toContain("job-9 (due 26 Dec 12:00 UTC), 2 more.");
		expect(message).not.toContain("job-10");
	});
});
