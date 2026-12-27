// The scheduled Temperature of Love run (./pkg-social.ts, titantf/titan#2305):
// every like on a February post pays once, also on the last day and after a
// day the server was down.
import { beforeEach, describe, expect, test } from "bun:test";
import { JobRunModel, PostModel } from "@hype/db";

import {
	clearCollections,
	makeUser,
	profileOf,
	setupTestDb,
	type TestUser,
} from "../services/casino/test-helpers";
import { LOVE_GEMS_PER_LIKE, loveWindow } from "../services/social/love";
import { temperatureOfLoveJob as job } from "./pkg-social";
import { bareContext } from "./test-helpers";

setupTestDb("jobs_temperature_of_love");
beforeEach(async () => {
	await clearCollections();
	await JobRunModel.deleteMany({});
	await JobRunModel.create({ name: job.name });
});

const at = (time: string) => new Date(`${time}Z`);

/** The scheduled run of that moment. */
const runAt = (time: string) =>
	job.run({ ...bareContext(job), startedAt: at(time), trigger: "cron" });

const likedPost = (author: TestUser, time: string, likeCount = 1) =>
	PostModel.create({
		authorId: author.userId,
		createdAt: at(time),
		likeCount,
		message: "with love",
	});

const likesPaid = async (author: TestUser) =>
	((await profileOf(author.id))?.gems ?? 0) / LOVE_GEMS_PER_LIKE;

describe("temperature-of-love", () => {
	test("the first run of March pays the last day of February, and March pays nothing", async () => {
		const author = await makeUser();
		await runAt("2027-02-28T00:07:00");
		await likedPost(author, "2027-02-28T12:00:00", 3);
		await likedPost(author, "2027-03-01T00:03:00", 50);
		expect(await runAt("2027-03-01T00:07:00")).toMatchObject({ likes: 3 });
		expect(await runAt("2027-03-01T00:07:01")).toMatchObject({ likes: 0 });
		expect(await runAt("2027-03-02T00:07:02")).toEqual({ skipped: true });
		expect(await likesPaid(author)).toBe(3);
	});

	test("a missed day is paid by the next run, once, also by two at the same moment", async () => {
		const author = await makeUser();
		await likedPost(author, "2027-02-10T12:00:00", 1);
		await runAt("2027-02-11T00:07:00");
		// Down on the 12th and the 13th.
		await likedPost(author, "2027-02-11T12:00:00", 10);
		await likedPost(author, "2027-02-12T12:00:00", 100);
		await likedPost(author, "2027-02-13T12:00:00", 1000);
		// The slower of two runs may give up; it never pays a post again.
		await Promise.allSettled([
			runAt("2027-02-14T00:07:00"),
			runAt("2027-02-14T00:07:00"),
		]);
		expect(await likesPaid(author)).toBe(1111);
		await runAt("2027-02-14T00:07:05");
		expect(await likesPaid(author)).toBe(1111);
	});

	test("a run that did not finish leaves its posts to the next one", async () => {
		const [first, second] = [await makeUser(), await makeUser()];
		await runAt("2027-02-19T00:07:00");
		await likedPost(first, "2027-02-19T12:00:00", 2);
		await likedPost(second, "2027-02-19T13:00:00", 4);
		// Cut off after the first author: `position` did not move.
		await PostModel.updateOne(
			{ authorId: first.userId },
			{ $set: { loveRewardedAt: at("2027-02-20T00:07:00") } }
		);
		expect(await runAt("2027-02-21T00:07:00")).toMatchObject({
			authors: 1,
			likes: 4,
		});
		expect(await likesPaid(second)).toBe(4);
	});

	test("loveWindow: only February, the last 24 hours or since the last run", () => {
		expect(loveWindow(at("2027-01-31T00:07:00"))).toBeNull();
		expect(loveWindow(at("2027-02-01T00:07:00"))).toEqual({
			from: at("2027-01-31T00:07:00"),
			to: at("2027-02-01T00:07:00"),
		});
		// The last run was in last year's event.
		expect(
			loveWindow(at("2027-02-01T00:07:00"), at("2026-03-01T00:07:00"))
		).toEqual({
			from: at("2027-01-31T00:00:00"),
			to: at("2027-02-01T00:07:00"),
		});
		expect(
			loveWindow(at("2027-03-05T00:07:00"), at("2027-02-27T00:07:00"))
		).toEqual({
			from: at("2027-02-27T00:07:00"),
			to: at("2027-03-01T00:00:00"),
		});
		expect(
			loveWindow(at("2027-03-05T00:07:00"), at("2027-03-01T00:07:00"))
		).toBeNull();
	});
});
