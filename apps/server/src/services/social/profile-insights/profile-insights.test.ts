// Profile insights (#924): counting views, viewers, link clicks and
// unfollows, the nightly daily totals, and who may read them.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	FollowModel,
	ProfileInsightDayModel,
	ProfileModel,
	ProfileViewerModel,
} from "@hype/db";

import { clearTestDatabase } from "../../../testing/db";
import { setupTestDb } from "../../commerce/test-helpers";
import { player } from "../../farm/test-helpers";
import { setBlock } from "../blocks";
import { addComment } from "../comments";
import { setFollow } from "../follows";
import { setPostLike } from "../post-reactions";
import { recordPostViews, recordShare } from "../post-views";
import { createPost } from "../posts";
import type { Reader } from "../reader";
import { profileInsights } from "./overview";
import { insightPosts } from "./posts";
import { recordLinkClick, recordProfileView } from "./record";
import { rollUpProfileInsights } from "./rollup";

setupTestDb("profile-insights");
beforeEach(clearTestDatabase);

const BROWSER =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const LIST = { kind: "posts", page: 1, sort: "latest" } as const;

const viewer = async (name: string, role = "user") => ({
	...(await player()),
	name,
	role,
});
type TestViewer = Awaited<ReturnType<typeof viewer>>;

const signedIn = (v: TestViewer, country = "DE"): Reader => ({
	agent: BROWSER,
	country,
	ip: "198.51.100.7",
	viewer: { id: v.id, role: v.role as never },
});
const anon = (ip: string, country?: string): Reader => ({
	agent: BROWSER,
	country,
	ip,
	viewer: null,
});

/** Noon and a bit of a day in March 2027. */
const march = (day: number, hour = 12) =>
	new Date(Date.UTC(2027, 2, day, hour, 30));

const week = (v: TestViewer, now: Date) =>
	profileInsights(v, { range: "7d" }, now);

describe("counting", () => {
	test("a visitor counts once a day; the owner and bots never", async () => {
		const owner = await viewer("own");
		const reader = signedIn(await viewer("reader"));
		const view = (who: Reader, now = march(10)) =>
			recordProfileView(owner.steamId, "feed", who, now);
		expect(await view(reader)).toBe(1);
		expect(await view(reader)).toBe(0);
		expect(await view(reader, march(11))).toBe(1);
		expect(await view(signedIn(owner))).toBe(0);
		expect(await view({ ...reader, agent: "Googlebot/2.1" })).toBe(0);
		const { totals, viewers } = await week(owner, march(11));
		expect(totals.views.value).toBe(2);
		expect(totals.viewers.value).toBe(2);
		expect(viewers.sources).toEqual([{ n: 2, source: "feed" }]);
		expect(viewers.countries).toEqual([{ code: "DE", n: 2 }]);
		expect(viewers.hours[12]).toBe(2);
	});

	test("a row never says who came by", async () => {
		const owner = await viewer("own");
		const guest = await viewer("guest");
		await recordProfileView(owner.steamId, "feed", signedIn(guest), march(10));
		await recordProfileView(
			owner.steamId,
			"outside",
			anon("203.0.113.9"),
			march(10)
		);
		const rows = await ProfileViewerModel.find({}, "+viewer").lean();
		expect(rows).toHaveLength(2);
		const text = JSON.stringify(rows);
		expect(text).not.toContain(guest.id);
		expect(text).not.toContain("203.0.113.9");
	});

	test("the same reader of a post and the profile is one viewer", async () => {
		const owner = await viewer("own");
		const fan = await viewer("fan");
		await setFollow(fan.userId, owner.steamId, true);
		const { postId } = await createPost(owner, "look");
		const reader = signedIn(fan);
		await recordPostViews([postId], reader, march(10), "feed");
		await recordProfileView(owner.steamId, "feed", reader, march(10));
		await recordProfileView(owner.steamId, "guild", anon("a"), march(10));
		const { days, viewers } = await week(owner, march(10));
		expect(days).toHaveLength(1);
		expect(days[0]).toMatchObject({
			followerViewers: 1,
			postViews: 1,
			profileViews: 2,
			viewers: 2,
		});
		expect(viewers).toMatchObject({ followers: 1, others: 1 });
	});

	test("only links the profile has are counted", async () => {
		const owner = await viewer("own");
		await ProfileModel.updateOne(
			{ userId: owner.userId },
			{ bio: "My site: https://example.com/me/." }
		);
		const reader = signedIn(await viewer("reader"));
		const click = (link: string) =>
			recordLinkClick(owner.steamId, link, reader, march(10));
		expect(await click("steam")).toBe(1);
		expect(await click("steam")).toBe(0);
		expect(await click("https://example.com/me")).toBe(1);
		expect(await click("https://elsewhere.example/")).toBe(0);
		const { links } = await week(owner, march(10));
		expect(links).toEqual([
			{ link: "example.com/me", n: 1 },
			{ link: "steam", n: 1 },
		]);
	});
});

describe("followers", () => {
	test("an unfollow and a block count, and the follow stays on its day", async () => {
		const owner = await viewer("own");
		const leaver = await viewer("leaver");
		const blocked = await viewer("blocked");
		const loyal = await viewer("loyal");
		for (const fan of [leaver, blocked, loyal]) {
			// biome-ignore lint/performance/noAwaitInLoops: follows happen one after the other
			await setFollow(fan.userId, owner.steamId, true);
		}
		await setFollow(leaver.userId, owner.steamId, false);
		await setFollow(leaver.userId, owner.steamId, false);
		await setBlock(owner.userId, blocked.steamId, true);
		expect(await FollowModel.countDocuments()).toBe(1);
		const { days, followers, totals } = await week(owner, new Date());
		expect(days.reduce((n, d) => n + d.follows, 0)).toBe(3);
		expect(days.reduce((n, d) => n + d.unfollows, 0)).toBe(2);
		expect(totals.netFollowers.value).toBe(1);
		expect(followers.total).toBe(1);
	});
});

describe("daily totals", () => {
	test("say the same as the rows, and a second run changes nothing", async () => {
		const owner = await viewer("own");
		const { postId } = await createPost(owner, "count me");
		for (const day of [8, 9, 10]) {
			for (const ip of ["a", "b"]) {
				const reader = anon(ip, "FR");
				// biome-ignore lint/performance/noAwaitInLoops: views happen one after the other
				await recordPostViews([postId], reader, march(day, 7), "profile");
				await recordProfileView(owner.steamId, "search", reader, march(day));
			}
		}
		const live = await week(owner, march(10, 20));
		expect(live.totals.views.value).toBe(12);
		await rollUpProfileInsights(march(10, 1));
		expect(await ProfileInsightDayModel.countDocuments()).toBe(2);
		expect(await week(owner, march(10, 20))).toEqual(live);
		expect((await rollUpProfileInsights(march(10, 1))).days).toBe(0);
		// The rows go after 30 days; the totals stay.
		await ProfileViewerModel.deleteMany({ day: { $lt: "2027-03-10" } });
		expect(await week(owner, march(10, 20))).toEqual(live);
	});

	test("the range is compared with the one before it", async () => {
		const owner = await viewer("own");
		await recordProfileView(owner.steamId, "feed", anon("a"), march(2));
		await recordProfileView(owner.steamId, "feed", anon("a"), march(10));
		await recordProfileView(owner.steamId, "feed", anon("b"), march(10));
		const { from, to, totals } = await week(owner, march(10));
		expect([from, to]).toEqual(["2027-03-04", "2027-03-10"]);
		expect(totals.views).toEqual({ previous: 1, value: 2 });
		// Before everything was counted there is nothing to compare with.
		const early = await week(owner, new Date("2026-12-28T12:00:00Z"));
		expect(early.totals.views).toEqual({ previous: null, value: 0 });
	});
});

describe("posts", () => {
	test("each with its numbers, most viewed first, replies apart", async () => {
		const owner = await viewer("own");
		const fan = await viewer("fan");
		const quiet = (await createPost(owner, "quiet words")).postId;
		const loud = (await createPost(owner, "loud words")).postId;
		await addComment(fan, quiet, "nice");
		await setPostLike(fan, loud, true);
		await recordPostViews([quiet, loud], signedIn(fan));
		await recordPostViews([quiet], anon("a"));
		expect(await recordShare(loud, signedIn(fan))).toBe(1);
		const { items } = await insightPosts(owner, { ...LIST, sort: "views" });
		expect(items.map((post) => post.id)).toEqual([quiet, loud]);
		expect(items[0]).toMatchObject({ comments: 1, kind: "posts", views: 2 });
		expect(items[1]).toMatchObject({ likes: 1, shares: 1, views: 1 });
		const found = await insightPosts(owner, { ...LIST, q: "loud" });
		expect(found.items.map((post) => post.id)).toEqual([loud]);
		const replies = await insightPosts(fan, { ...LIST, kind: "replies" });
		expect(replies.items).toHaveLength(1);
		const id = replies.items[0]?.id ?? "";
		expect(await recordPostViews([id], signedIn(owner))).toBe(1);
		const one = await insightPosts(fan, { ...LIST, id });
		expect(one.items[0]).toMatchObject({ kind: "replies", views: 1 });
	});
});

describe("who may read", () => {
	test("the player and staff, nobody else", async () => {
		const owner = await viewer("own");
		const other = await viewer("other");
		const mod = await viewer("mod", "mod");
		const asked = { player: owner.steamId, range: "7d" } as const;
		await expect(profileInsights(other, asked)).rejects.toMatchObject({
			status: 403,
		});
		await expect(profileInsights(null, asked)).rejects.toMatchObject({
			status: 403,
		});
		await expect(
			insightPosts(other, { ...LIST, player: owner.steamId })
		).rejects.toMatchObject({ status: 403 });
		expect((await profileInsights(owner, asked)).player.steamId).toBe(
			owner.steamId
		);
		expect((await profileInsights(mod, asked)).player.steamId).toBe(
			owner.steamId
		);
	});
});
