// "Part of this failed" (#2598): a run that could not do all of its work is a
// success with an alert in plain words for staff, once a day per job.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";
import { warnedBy } from "../testing/warned";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { JobRunModel, mongoose } = await import("@hype/db");
await import("../services");
const { sendJobAlert } = await import("./alert");
const { jobs, runJob } = await import("./index");
const { alertPartFailed, failedIn, PART_FAILED_ALERT } = await import(
	"./part-failed"
);
const { defineJob } = await import("./types");

const HOUR_MS = 3_600_000;
/** The jobs that go on past an item they could not do. */
const PART_JOBS = [
	"achievements-first-look",
	"admin-discord-ban-sync",
	"admin-strike-bans",
	"avatar-looks-sync",
	"birthday-alerts",
	"birthday-titan-gift",
	"campaign-bonus-recheck",
	"challenges-santa-hat-to-pack",
	"core-referral-rewards",
	"discord-feed-retry",
	"draw-lottery",
	"expire-buy-orders",
	"gallery-video-sweep",
	"game-group-quests",
	"guild-contract-weeks",
	"legends-loot",
	"medals-catch-up",
	"partner-xp-held",
	"pet-stadiums",
	"player-contracts-lifecycle",
	"push-dispatch",
	"season-rollover",
	"sponsored-quests-lifecycle",
	"titles-maniac",
];

beforeAll(async () => {
	await resetTestDatabase();
	await JobRunModel.init();
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const partJob = (name: string, failed: number, partFailed?: string) =>
	defineJob({
		name,
		partFailed,
		run: () => Promise.resolve({ done: 3, failed }),
		schedule: "0 0 * * *",
	});

const alertsOf = (job: ReturnType<typeof partJob>) =>
	warnedBy("job.alert", () => runJob(job, "cron"));

describe("part of a run failed", () => {
	test("counts only a number above 0 in `failed`", () => {
		expect(failedIn({ failed: 2 })).toBe(2);
		for (const result of [
			undefined,
			null,
			"ok",
			{},
			{ failed: 0 },
			{ failed: ["a"] },
		]) {
			expect(failedIn(result)).toBe(0);
		}
	});

	test("the run is a success, and staff read what it means", async () => {
		const job = partJob("test-part", 2, "Some players got nothing.");
		const { events, result } = await alertsOf(job);
		expect(result).toMatchObject({ ran: true, status: "ok" });
		expect(events).toMatchObject([
			{
				data: { failed: 2 },
				job: "test-part",
				kind: PART_FAILED_ALERT,
				message:
					"Some players got nothing. Failed in this run: 2. The reason is in the site's log.",
			},
		]);
	});

	test("no alert when nothing failed, or for a job without the text", async () => {
		const fine = await alertsOf(partJob("test-part-fine", 0, "Some failed."));
		const silent = await alertsOf(partJob("test-part-silent", 2));
		expect([...fine.events, ...silent.events]).toEqual([]);
	});

	test("staff get it once a day, also when a run in between was fine", async () => {
		const job = partJob("test-part-daily", 0, "Some players got nothing.");
		const start = Date.now();
		const posts: string[] = [];
		const failAt = (now: number) =>
			alertPartFailed(job, { failed: 1 }, async (kind, message) => {
				await sendJobAlert(
					{ job: job.name, kind, lines: [], staff: message, title: job.name },
					{
						now,
						postToStaff: (_key, body) => {
							posts.push(JSON.stringify(body));
							return Promise.resolve("sent");
						},
						url: "",
					}
				);
			});
		// The run makes the row the day is counted on.
		await runJob(job, "cron");
		await failAt(start);
		expect(posts).toHaveLength(1);
		expect(posts[0]).toContain("Some players got nothing.");
		await runJob(job, "cron");
		await failAt(start + 23 * HOUR_MS);
		expect(posts).toHaveLength(1);
		// The next day's run is 40 seconds faster.
		await failAt(start + 24 * HOUR_MS - 40_000);
		expect(posts).toHaveLength(2);
	});

	test("the jobs that can fail for a part have the text", () => {
		expect(
			jobs
				.filter((job) => job.partFailed)
				.map((job) => job.name)
				.sort()
		).toEqual(PART_JOBS);
	});
});
