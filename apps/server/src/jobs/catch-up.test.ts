// Missed, cut-off and failed runs of daily and weekly jobs are made up for
// once (./catch-up.ts, titantf/titan#2304), also with two servers looking at
// the same moment.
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
process.env.JOBS_ENABLED = "false";

const { JobRunModel, mongoose, ProfileModel } = await import("@hype/db");
await import("../services");
const { findJob, jobs, runJob, scheduleIntervalMs, stopJobs } = await import(
	"./index"
);
const { catchUpMissed } = await import("./catch-up");
const { undoDrainForTests } = await import("./runner");
const { defineJob } = await import("./types");
const { weekStamp } = await import(
	"../services/game/players-chat/weekly-claim"
);

const DAY_MS = 86_400_000;
const NOW = new Date("2026-10-23T10:00:00.000Z");
/** The daily slot before NOW, and the one before that. */
const SLOT = new Date("2026-10-23T00:00:00.000Z");
const YESTERDAY = new Date("2026-10-22T00:00:00.000Z");

/** A daily job that counts its runs; `fail` makes a run throw. */
function dailyJob({ catchUp = true, fail = (): boolean => false } = {}) {
	const slots: (Date | undefined)[] = [];
	const job = defineJob({
		catchUp,
		name: "test-daily",
		run: (ctx) => {
			slots.push(ctx.slot);
			return fail() ? Promise.reject(new Error("down")) : Promise.resolve("ok");
		},
		schedule: "0 0 * * *",
	});
	return { job, slots };
}

/** The row of a job whose run of yesterday went well. */
const lastRun = (extra: Record<string, unknown> = {}) =>
	JobRunModel.create({
		lastFinishedAt: YESTERDAY,
		lastSlot: YESTERDAY,
		lastStatus: "ok",
		lastSuccessAt: YESTERDAY,
		name: "test-daily",
		...extra,
	});

beforeAll(async () => {
	await resetTestDatabase();
	await JobRunModel.init();
}, 120_000);

beforeEach(async () => {
	await JobRunModel.deleteMany({});
});

afterAll(async () => {
	undoDrainForTests();
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("catchUpMissed", () => {
	test("a slot the server was down for runs once, also from two servers at once", async () => {
		const { job, slots } = dailyJob();
		await lastRun();
		const ran = await Promise.all([
			catchUpMissed(NOW, [job]),
			catchUpMissed(NOW, [job]),
		]);
		expect(ran.flat()).toEqual([job.name]);
		expect(await catchUpMissed(NOW, [job])).toEqual([]);
		// The run knows which time it is for.
		expect(slots).toEqual([SLOT]);
		// A late tick of the same slot finds it done.
		expect(await runJob(job, "cron", { slot: SLOT })).toEqual({
			ran: false,
			reason: "locked",
		});
		expect(slots).toHaveLength(1);
	});

	test("a run cut off after it claimed its slot is made up for once its lock is free", async () => {
		const { job, slots } = dailyJob();
		await lastRun({
			lastSlot: SLOT,
			lastStatus: "running",
			lockedBy: "another server",
			lockedUntil: new Date(Date.now() + 60_000),
		});
		expect(await catchUpMissed(NOW, [job])).toEqual([]);
		await JobRunModel.updateOne(
			{ name: job.name },
			{ $set: { lockedUntil: new Date(0) } }
		);
		expect(await catchUpMissed(NOW, [job])).toEqual([job.name]);
		expect(await catchUpMissed(NOW, [job])).toEqual([]);
		expect(slots).toHaveLength(1);
	});

	test("a failed run is tried again an hour later, not every 5 minutes", async () => {
		let down = true;
		const { job, slots } = dailyJob({ fail: () => down });
		await lastRun();
		expect(await catchUpMissed(NOW, [job])).toEqual([job.name]);
		await JobRunModel.updateOne(
			{ name: job.name },
			{ $set: { lastFinishedAt: NOW } }
		);
		down = false;
		const later = (minutes: number) =>
			catchUpMissed(new Date(NOW.getTime() + minutes * 60_000), [job]);
		expect(await later(5)).toEqual([]);
		expect(await later(59)).toEqual([]);
		expect(await later(61)).toEqual([job.name]);
		expect(await later(121)).toEqual([]);
		expect(slots).toHaveLength(2);
	});

	test("nothing runs when the slot was done, is just due, or is none of its business", async () => {
		const { job, slots } = dailyJob();
		// Never ran: a new job waits for its first slot.
		expect(await catchUpMissed(NOW, [job])).toEqual([]);
		await lastRun();
		// One minute after the slot: its own tick runs it.
		expect(
			await catchUpMissed(new Date(SLOT.getTime() + 60_000), [job])
		).toEqual([]);
		const { job: plain } = dailyJob({ catchUp: false });
		expect(await catchUpMissed(NOW, [plain])).toEqual([]);
		// Done for this slot, by the schedule or by hand.
		await JobRunModel.updateOne(
			{ name: job.name },
			{ $set: { lastSuccessAt: new Date(SLOT.getTime() + 1000) } }
		);
		expect(await catchUpMissed(NOW, [job])).toEqual([]);
		expect(slots).toEqual([]);
	});
});

describe("jobs that are made up for", () => {
	test("the daily and weekly jobs that pay, reset or post for a day opt in", () => {
		const names = jobs.filter((job) => job.catchUp).map((job) => job.name);
		expect(names).toEqual(
			expect.arrayContaining([
				"advent-last-door-reminder",
				"casino-lottery-report",
				"casino-safe-report",
				"commerce-creator-credits",
				"event-report-daily",
				"medals-catch-up",
				"reset-weekly-rewards",
				"restock-contracts",
				"temperature-of-love",
				"titles-award",
				"titles-maniac",
				"wedding-anniversaries",
			])
		);
		for (const job of jobs.filter((j) => j.catchUp)) {
			expect(scheduleIntervalMs(job.schedule)).toBeGreaterThanOrEqual(DAY_MS);
		}
	});

	test("a missed Monday opens the weekly playtime rewards again, and pays nobody twice", async () => {
		const job = findJob("reset-weekly-rewards");
		if (!job) {
			throw new Error("reset-weekly-rewards is not registered");
		}
		const now = new Date();
		const week = weekStamp(now);
		const userId = new mongoose.Types.ObjectId();
		await ProfileModel.create({
			steamId: "76561198000000001",
			userId,
			// Last week's 5 and 15 hours, and this week's 30 hours.
			weekly: { h5: week - 7, h15: week - 7, h30: week },
		});
		await JobRunModel.create({
			lastSlot: new Date(now.getTime() - 8 * DAY_MS),
			lastStatus: "ok",
			lastSuccessAt: new Date(now.getTime() - 8 * DAY_MS),
			name: job.name,
		});
		// The first two minutes of a Monday belong to the tick.
		const later = new Date(Math.max(now.getTime(), week * DAY_MS + 180_000));
		const ran = await Promise.all([
			catchUpMissed(later, [job]),
			catchUpMissed(later, [job]),
		]);
		expect(ran.flat()).toEqual([job.name]);
		const weekly = async () =>
			(await ProfileModel.findOne({ userId }).lean())?.weekly;
		expect(await weekly()).toMatchObject({ h5: 0, h15: 0, h30: week });
		// A reward claimed after the late reset stays claimed.
		await ProfileModel.updateOne({ userId }, { $set: { "weekly.h5": week } });
		expect(await catchUpMissed(later, [job])).toEqual([]);
		await runJob(job, "manual");
		expect(await weekly()).toMatchObject({ h5: week, h15: 0, h30: week });
	});
});

// Last: stopJobs() puts this module's runner in the draining state.
describe("a server that stops", () => {
	test("a run that stops early and returns is not a success, so it is made up for", async () => {
		await lastRun();
		let started: () => void = () => undefined;
		const running = new Promise<void>((resolve) => {
			started = resolve;
		});
		const job = defineJob({
			catchUp: true,
			name: "test-daily",
			run: (ctx) =>
				new Promise((resolve) => {
					ctx.signal.addEventListener("abort", () => resolve("half"));
					started();
				}),
			schedule: "0 0 * * *",
		});
		const run = runJob(job, "cron", { slot: SLOT });
		await running;
		await stopJobs({ graceMs: 2000 });
		expect(await run).toMatchObject({ ran: true, status: "interrupted" });
		const doc = await JobRunModel.findOne({ name: job.name }).lean();
		expect(doc?.lastStatus).toBe("interrupted");
		expect(doc?.lastSlot).toEqual(SLOT);
		// Still yesterday's: what catchUpMissed looks at.
		expect(doc?.lastSuccessAt).toEqual(YESTERDAY);
		expect(doc?.lockedUntil?.getTime() ?? 0).toBeLessThanOrEqual(Date.now());
	});
});
