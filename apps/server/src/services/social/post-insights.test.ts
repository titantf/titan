// Post insights (#790): counting views, profile visits and follows from a
// post, and what the author sees about them.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	FollowModel,
	mongoose,
	PostInsightModel,
	PostLikeModel,
	PostModel,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import {
	compareToTypical,
	median,
	postActivity,
	postInsights,
} from "./post-insights";
import {
	countFollowFromPost,
	isBotAgent,
	type Reader,
	recordPostViews,
	recordProfileVisit,
} from "./post-views";
import { createPost } from "./posts";

setupTestDb("post-insights");
beforeEach(clearTestDatabase);

const HOUR = 3_600_000;
const BROWSER =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const viewer = async (name: string, role = "user") => ({
	...(await player()),
	name,
	role,
});

const signedIn = (v: { id: string; role: string }): Reader => ({
	agent: BROWSER,
	ip: "198.51.100.7",
	viewer: { id: v.id, role: v.role as never },
});

const ALL = { audience: "all", range: "since" } as const;

/** A post `hoursAgo` old. */
async function postAt(author: { id: string }, text: string, hoursAgo: number) {
	const { postId } = await createPost(author as never, text);
	await PostModel.updateOne(
		{ _id: postId },
		{ createdAt: new Date(Date.now() - hoursAgo * HOUR) }
	);
	return postId;
}

describe("counting", () => {
	test("a reader counts once a day; the author and bots never", async () => {
		const author = await viewer("ins-op");
		const reader = await viewer("ins-reader");
		const postId = await postAt(author, "count me", 2);
		expect(await recordPostViews([postId], signedIn(author))).toBe(0);
		expect(await recordPostViews([postId, postId], signedIn(reader))).toBe(1);
		expect(await recordPostViews([postId], signedIn(reader))).toBe(0);
		const tomorrow = new Date(Date.now() + 24 * HOUR);
		expect(await recordPostViews([postId], signedIn(reader), tomorrow)).toBe(1);
		const bot = { ...signedIn(reader), agent: "Googlebot/2.1", viewer: null };
		expect(await recordPostViews([postId], bot)).toBe(0);
		const { metrics } = await postInsights(postId, author, ALL, tomorrow);
		expect(metrics.views.value).toBe(2);
		expect(metrics.viewers.value).toBe(1);
	});

	test("a signed-out reader is a daily hash, never the address", async () => {
		const author = await viewer("anon-op");
		const postId = await postAt(author, "anon read", 1);
		const anon: Reader = { agent: BROWSER, ip: "203.0.113.9", viewer: null };
		expect(await recordPostViews([postId], anon)).toBe(1);
		expect(await recordPostViews([postId], anon)).toBe(0);
		const row = await PostInsightModel.findOne({ postId }).lean();
		expect(row?.viewer.startsWith("a:")).toBe(true);
		expect(JSON.stringify(row)).not.toContain("203.0.113.9");
		expect(row?.userId).toBeUndefined();
	});

	test("bad ids and missing posts are skipped", async () => {
		const reader = await viewer("skip-reader");
		const missing = new mongoose.Types.ObjectId().toHexString();
		expect(await recordPostViews(["nope", missing], signedIn(reader))).toBe(0);
	});

	test("profile visits and follows from the post", async () => {
		const author = await viewer("pv-op");
		const other = await viewer("pv-other");
		const fan = await viewer("pv-fan");
		const postId = await postAt(author, "visit me", 3);
		expect(await recordProfileVisit(postId, signedIn(fan))).toBe(1);
		await FollowModel.create({
			followeeId: new mongoose.Types.ObjectId(author.id),
			followerId: new mongoose.Types.ObjectId(fan.id),
		});
		await countFollowFromPost(postId, fan, author.steamId);
		// Following someone else from the post isn't a follow of its author.
		await countFollowFromPost(postId, fan, other.steamId);
		const { metrics } = await postInsights(postId, author, ALL);
		expect(metrics.profileVisits.value).toBe(1);
		expect(metrics.follows.value).toBe(1);
		const followers = await postInsights(postId, author, {
			audience: "followers",
			range: "since",
		});
		expect(followers.metrics.profileVisits.value).toBe(0);
	});

	test("bot user agents", () => {
		expect(isBotAgent(BROWSER)).toBe(false);
		expect(isBotAgent("")).toBe(true);
		expect(isBotAgent(null)).toBe(true);
		expect(isBotAgent("Mozilla/5.0 (compatible; bingbot/2.0)")).toBe(true);
		expect(isBotAgent("Mozilla/5.0 HeadlessChrome/120.0")).toBe(true);
		expect(isBotAgent("curl/8.5.0")).toBe(true);
	});
});

describe("what the author sees", () => {
	test("staff read the numbers, not who did what (#1528)", async () => {
		const author = await viewer("staff-op");
		const reader = await viewer("staff-reader");
		const mod = await viewer("staff-mod", "mod");
		const postId = await postAt(author, "for staff too", 1);
		await recordPostViews([postId], signedIn(reader));
		const own = await postInsights(postId, author, ALL);
		expect(own.metrics.views.value).toBe(1);
		const seen = await postInsights(postId, mod, ALL);
		expect(seen.metrics).toEqual(own.metrics);
		await expect(
			postActivity(postId, mod, { sort: "newest" })
		).rejects.toMatchObject({ status: 403 });
	});

	test("no other player", async () => {
		const author = await viewer("own-op");
		const reader = await viewer("own-reader");
		const postId = await postAt(author, "mine", 1);
		await expect(postInsights(postId, reader, ALL)).rejects.toMatchObject({
			status: 403,
		});
		await expect(
			postActivity(postId, reader, { sort: "newest" })
		).rejects.toMatchObject({ status: 403 });
		await expect(postInsights(postId, null, ALL)).rejects.toMatchObject({
			status: 403,
		});
	});

	test("against the typical post, at the same age", async () => {
		const author = await viewer("typ-op");
		const readers = await Promise.all(
			Array.from({ length: 8 }, (_, i) => viewer(`typ-r${i}`))
		);
		// Three earlier posts, two readers each in their first hours.
		const earlier = await Promise.all(
			[50, 40, 30].map((hours, i) => postAt(author, `earlier ${i}`, hours))
		);
		await Promise.all(
			readers.slice(0, 2).map((r) => recordPostViews(earlier, signedIn(r)))
		);
		// Rows written now are at each post's current age; move them to hour 0.
		await PostInsightModel.updateMany({}, { ageH: 0 });
		const postId = await postAt(author, "the new one", 1);
		await Promise.all(
			readers.map((r) => recordPostViews([postId], signedIn(r)))
		);
		const data = await postInsights(postId, author, ALL);
		expect(data.typicalOf).toBe(3);
		expect(data.metrics.views).toEqual({
			compare: "higher",
			typical: 2,
			value: 8,
		});
		expect(data.metrics.follows.compare).toBe("typical");
		const last = data.series.at(-1);
		expect(last?.post).toBe(8);
		expect(last?.typical).toBe(2);
		expect(data.series[0]).toEqual({ hour: 0, post: 0, typical: 0 });
	});

	test("no comparison with fewer than 3 earlier posts", async () => {
		const author = await viewer("few-op");
		await postAt(author, "only one before", 10);
		const postId = await postAt(author, "second", 1);
		const data = await postInsights(postId, author, {
			audience: "all",
			range: "day",
		});
		expect(data.metrics.views).toEqual({
			compare: null,
			typical: null,
			value: 0,
		});
		expect(data.typicalOf).toBe(0);
		// A day in hours, the post only an hour or two into it.
		expect(data.series.at(-1)?.hour).toBe(24);
		expect(data.series.at(-1)?.post).toBeNull();
	});

	test("the activity list: likers, whom the author follows, pages", async () => {
		const author = await viewer("act-op");
		const likers = await Promise.all(
			Array.from({ length: 3 }, (_, i) => viewer(`act-l${i}`))
		);
		const postId = await postAt(author, "like me", 1);
		await PostLikeModel.insertMany(
			likers.map((l, i) => ({
				createdAt: new Date(Date.now() - (3 - i) * 60_000),
				postId,
				userId: new mongoose.Types.ObjectId(l.id),
			}))
		);
		await FollowModel.create([
			{
				followeeId: new mongoose.Types.ObjectId(likers[0]?.id),
				followerId: new mongoose.Types.ObjectId(author.id),
			},
			{
				followeeId: new mongoose.Types.ObjectId(author.id),
				followerId: new mongoose.Types.ObjectId(likers[1]?.id),
			},
		]);
		const newest = await postActivity(postId, author, { sort: "newest" });
		expect(newest.items.map((i) => i.user.id)).toEqual(
			[...likers].reverse().map((l) => l.id)
		);
		expect(newest.items.map((i) => i.following)).toEqual([false, false, true]);
		expect(newest.items.map((i) => i.followedBy)).toEqual([false, true, false]);
		expect(newest.nextCursor).toBeNull();
		const oldest = await postActivity(postId, author, { sort: "oldest" });
		expect(oldest.items[0]?.user.id).toBe(likers[0]?.id);
	});
});

describe("helpers", () => {
	test("median and the typical band", () => {
		expect(median([])).toBeNull();
		expect(median([3, 1, 2])).toBe(2);
		expect(median([1, 2, 3, 4])).toBe(2.5);
		expect(compareToTypical(5, null)).toBeNull();
		expect(compareToTypical(10, 5)).toBe("higher");
		expect(compareToTypical(6, 5)).toBe("typical");
		expect(compareToTypical(1, 2)).toBe("typical");
		expect(compareToTypical(1, 10)).toBe("lower");
	});
});
