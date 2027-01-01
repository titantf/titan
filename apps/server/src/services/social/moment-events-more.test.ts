// The newest moments (#1739): which milestones make a post, and that something
// that happens once is told once.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";

import {
	DELETED,
	MarriageModel,
	type mongoose,
	PostModel,
	ProfileModel,
} from "@hype/db";

import { makeUser, setupTestDb } from "../commerce/test-helpers";
import { shareAnniversaries } from "./anniversaries";
import {
	playtimeMilestone,
	shareBirthday,
	shareClimbBest,
	shareCommunityPlace,
	shareMissionDone,
	sharePlaytime,
	withdrawScreenshot,
} from "./moment-events-more";
import { shareThings } from "./moment-events-site";

setupTestDb("moments_more");
beforeEach(async () => {
	await Promise.all([PostModel.deleteMany({}), MarriageModel.deleteMany({})]);
});

const HOUR = 3600;

const visible = (authorId: mongoose.Types.ObjectId) =>
	PostModel.find({ authorId, deleted: DELETED.visible })
		.sort({ _id: 1 })
		.lean();

describe("playtime", () => {
	test("the first hours, then every 500", () => {
		expect(playtimeMilestone(9 * HOUR, 9.9 * HOUR)).toBeNull();
		expect(playtimeMilestone(9.9 * HOUR, 10 * HOUR)).toBe(10);
		expect(playtimeMilestone(10 * HOUR, 11 * HOUR)).toBeNull();
		expect(playtimeMilestone(249 * HOUR, 251 * HOUR)).toBe(250);
		expect(playtimeMilestone(499 * HOUR, 500 * HOUR)).toBe(500);
		expect(playtimeMilestone(501 * HOUR, 999 * HOUR)).toBeNull();
		expect(playtimeMilestone(999 * HOUR, 1001 * HOUR)).toBe(1000);
	});

	test("a round past a milestone posts it", async () => {
		const user = await makeUser();
		await sharePlaytime(user, 99 * HOUR, 101 * HOUR, {});
		await sharePlaytime(user, 101 * HOUR, 102 * HOUR, {});
		const posts = await visible(user);
		expect(posts.map(({ payload }) => payload)).toEqual([{ hours: 100 }]);
	});
});

describe("what happens once is told once", () => {
	test("a higher floor of the Climb, never a low or an old one", async () => {
		const user = await makeUser();
		await shareClimbBest(user, 12, {});
		await shareClimbBest(user, 30, {});
		await shareClimbBest(user, 30, {});
		const later = new Date(Date.now() + 48 * HOUR * 1000);
		await shareClimbBest(user, 31, { now: later });
		expect((await visible(user)).map(({ payload }) => payload)).toEqual([
			{ floor: 30 },
			{ floor: 31 },
		]);
	});

	test("one post a birthday, also when the player removed it", async () => {
		const user = await makeUser();
		const birthday = { steamId: "7", year: 2026 };
		await shareBirthday(user, birthday, {});
		await PostModel.updateMany({}, { deleted: DELETED.author });
		await shareBirthday(user, birthday, {});
		expect(await PostModel.countDocuments({ kind: "birthday" })).toBe(1);
	});

	test("missions of an evening join one post", async () => {
		const user = await makeUser();
		const mission = (id: string) => ({ id, map: "mvm_decoy", name: id });
		await shareMissionDone(user, mission("one"), {});
		await shareMissionDone(user, mission("two"), {});
		const [post, ...rest] = await visible(user);
		expect(rest).toEqual([]);
		expect(post?.payload).toMatchObject({ count: 2, total: 2 });
	});
});

test("only the best three places of a community goal", async () => {
	const user = await makeUser();
	await shareCommunityPlace(user, { rank: 4, week: 12 }, {});
	expect(await visible(user)).toEqual([]);
	await shareCommunityPlace(user, { rank: 3, week: 12 }, {});
	expect(await visible(user)).toHaveLength(1);
});

test("a picture taken off the wall leaves its post", async () => {
	const user = await makeUser();
	const picture = (id: string) => [{ id, name: id }];
	await shareThings("screenshot_shared", user, picture("one"), {});
	await shareThings("screenshot_shared", user, picture("two"), {});
	await withdrawScreenshot("one");
	const [post] = await visible(user);
	expect(post?.payload).toMatchObject({ things: [{ id: "two" }] });
	await withdrawScreenshot("two");
	expect(await visible(user)).toEqual([]);
});

describe("wedding anniversaries", () => {
	const TODAY = new Date("2026-06-15T00:07:00Z");

	const marry = async (since: string, partner = {}) => {
		const [source, target] = await Promise.all([
			makeUser(),
			makeUser({}, partner),
		]);
		const steamIdOf = async (userId: mongoose.Types.ObjectId) =>
			(await ProfileModel.findOne({ userId }).lean())?.steamId ?? "";
		const partnerSteamId = await steamIdOf(target);
		await MarriageModel.create({
			since: new Date(since),
			sourceSteamId: await steamIdOf(source),
			sourceUserId: source,
			targetSteamId: partnerSteamId,
			targetUserId: target,
		});
		return { partnerSteamId, source };
	};

	test("one post a couple on their day, however often the job runs", async () => {
		const { partnerSteamId, source } = await marry("2023-06-15T20:00:00Z");
		await marry("2023-06-16T20:00:00Z");
		await marry("2026-06-15T00:01:00Z");
		expect(await shareAnniversaries(TODAY)).toEqual({ couples: 1, posted: 1 });
		expect(await shareAnniversaries(TODAY)).toEqual({ couples: 1, posted: 0 });
		const [post] = await visible(source);
		expect(post?.payload).toMatchObject({ partnerSteamId, years: 3 });
	});

	test("a post that fails does not keep back the other couples (#6482)", async () => {
		await marry("2023-06-15T20:00:00Z");
		await marry("2024-06-15T20:00:00Z");
		const posts = () => PostModel.countDocuments({ kind: "anniversary" });
		const before = await posts();
		const spy = spyOn(PostModel, "exists").mockImplementationOnce((() =>
			Promise.reject(new Error("no answer"))) as never);
		try {
			await expect(shareAnniversaries(TODAY)).rejects.toThrow(
				"1 wedding anniversaries could not be posted"
			);
		} finally {
			spy.mockRestore();
		}
		expect((await posts()) - before).toBe(1);
		// Another run for the same day posts the one that is missing.
		expect(await shareAnniversaries(TODAY)).toEqual({ couples: 2, posted: 1 });
		expect((await posts()) - before).toBe(2);
	});

	test("none when either partner is private or turned it off", async () => {
		await marry("2023-06-15T20:00:00Z", { settings: { privateProfile: true } });
		await marry("2023-06-15T20:00:00Z", {
			settings: { feedAnniversaries: false },
		});
		expect(await shareAnniversaries(TODAY)).toEqual({ couples: 2, posted: 0 });
	});
});
