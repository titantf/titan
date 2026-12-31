// Forum thread insights (#1213): counting reads of a thread and what its
// author and staff see about them.
// Run: cd apps/server && bun test src/services/forum/thread-insights.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import { OLD_CHROME_BEFORE } from "@hype/contracts/old-chrome";
import {
	FollowModel,
	ForumCommentModel,
	ForumReactionModel,
	ForumSubscriptionModel,
	ForumThreadInsightModel,
	ForumThreadModel,
	ForumViewModel,
	mongoose,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { ForumError } from "./errors";
import { threadInsights } from "./thread-insights";
import { type Reader, recordThreadView } from "./thread-views";

setupTestDb("forum-thread-insights");
beforeEach(clearTestDatabase);

const { ObjectId } = mongoose.Types;
const HOUR = 3_600_000;
const BROWSER = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${OLD_CHROME_BEFORE}.0 Safari/537.36`;
/** A crawler that poses as a person (#2095). */
const OLD_CHROME =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36";
const ALL = { audience: "all", range: "since" } as const;

const user = async (role = "user") => ({ ...(await player()), role });
type User = Awaited<ReturnType<typeof user>>;

const signedIn = (u: User): Reader => ({
	agent: BROWSER,
	ip: "198.51.100.7",
	viewer: { id: u.id, role: u.role },
});
const anon = (ip = "203.0.113.9"): Reader => ({
	agent: BROWSER,
	ip,
	viewer: null,
});

/** A thread by `author`, `hoursAgo` old. */
async function threadAt(author: User, hoursAgo: number, title = "A thread") {
	const thread = await ForumThreadModel.create({
		authorId: author.userId,
		createdAt: new Date(Date.now() - hoursAgo * HOUR),
		steamId: author.steamId,
		title,
	});
	return String(thread._id);
}

const oid = (id: string) => new ObjectId(id);

describe("counting", () => {
	test("a reader counts once a day; the author and bots never", async () => {
		const author = await user();
		const reader = await user();
		const id = await threadAt(author, 2);
		expect(await recordThreadView(id, signedIn(author))).toEqual({
			counted: true,
			daily: false,
		});
		expect(await recordThreadView(id, signedIn(reader))).toEqual({
			counted: true,
			daily: true,
		});
		expect(await recordThreadView(id, signedIn(reader))).toEqual({
			counted: false,
			daily: false,
		});
		const tomorrow = new Date(Date.now() + 24 * HOUR);
		expect((await recordThreadView(id, signedIn(reader), tomorrow)).daily).toBe(
			true
		);
		const bot = { ...anon(), agent: "Googlebot/2.1" };
		expect(await recordThreadView(id, bot)).toEqual({
			counted: false,
			daily: false,
		});
		const crawler = { ...anon(), agent: OLD_CHROME };
		expect((await recordThreadView(id, crawler)).daily).toBe(false);
		// The legacy unique view (viewCount) still counts the author once.
		const thread = await ForumThreadModel.findById(id).lean();
		expect(thread?.viewCount).toBe(2);
		const { metrics } = await threadInsights(id, author, ALL, tomorrow);
		expect(metrics.views.value).toBe(2);
		expect(metrics.viewers.value).toBe(1);
		// Reach: signed-in players who ever opened it, the author left out.
		expect(metrics.reach.value).toBe(1);
	});

	test("a signed-out reader counts as a daily hash, never the address", async () => {
		const author = await user();
		const id = await threadAt(author, 1);
		expect((await recordThreadView(id, anon())).daily).toBe(true);
		expect((await recordThreadView(id, anon())).daily).toBe(false);
		expect((await recordThreadView(id, anon("203.0.113.10"))).daily).toBe(true);
		const row = await ForumThreadInsightModel.findOne({ threadId: oid(id) })
			.lean()
			.exec();
		expect(row?.viewer.startsWith("a:")).toBe(true);
		expect(JSON.stringify(row)).not.toContain("203.0.113.9");
		expect(row?.userId).toBeUndefined();
		// No ForumView row (and no viewCount) for a signed-out reader.
		expect(await ForumViewModel.countDocuments({ threadId: oid(id) })).toBe(0);
		const { metrics } = await threadInsights(id, author, ALL);
		expect(metrics.views.value).toBe(2);
		expect(metrics.reach.value).toBe(0);
	});

	test("a missing thread is a 404", async () => {
		const reader = await user();
		const missing = new ObjectId().toHexString();
		await expect(recordThreadView(missing, signedIn(reader))).rejects.toThrow(
			ForumError
		);
	});
});

describe("who sees them", () => {
	test("the author and staff; nobody else", async () => {
		const author = await user();
		const mod = await user("mod");
		const other = await user();
		const id = await threadAt(author, 1);
		expect((await threadInsights(id, author, ALL)).metrics.views.value).toBe(0);
		expect((await threadInsights(id, mod, ALL)).metrics.views.value).toBe(0);
		const denied = await threadInsights(id, other, ALL).catch((e) => e);
		expect(denied).toBeInstanceOf(ForumError);
		expect(denied.status).toBe(403);
		const signedOut = await threadInsights(id, null, ALL).catch((e) => e);
		expect(signedOut.status).toBe(403);
	});
});

describe("engagement", () => {
	test("replies, reactions and subscribers from others, by audience", async () => {
		const author = await user();
		const fan = await user();
		const stranger = await user();
		const id = await threadAt(author, 5);
		const threadId = oid(id);
		const at = (h: number) => new Date(Date.now() - (5 - h) * HOUR);
		await FollowModel.create({
			followeeId: author.userId,
			followerId: fan.userId,
		});
		await ForumCommentModel.create([
			{
				authorId: fan.userId,
				createdAt: at(1),
				steamId: fan.steamId,
				threadId,
			},
			{
				authorId: stranger.userId,
				createdAt: at(2),
				steamId: stranger.steamId,
				threadId,
			},
			// The author's own reply and a deleted one don't count.
			{
				authorId: author.userId,
				createdAt: at(2),
				steamId: author.steamId,
				threadId,
			},
			{
				authorId: stranger.userId,
				createdAt: at(3),
				deleted: 1,
				steamId: stranger.steamId,
				threadId,
			},
		]);
		await ForumReactionModel.create([
			{
				createdAt: at(1),
				emoteId: new ObjectId(),
				threadId,
				userId: fan.userId,
			},
			{
				createdAt: at(1),
				emoteId: new ObjectId(),
				threadId,
				userId: author.userId,
			},
		]);
		await ForumSubscriptionModel.create([
			// The author is subscribed to their own thread on creation.
			{ createdAt: at(0), threadId, userId: author.userId },
			{ createdAt: at(3), threadId, userId: stranger.userId },
		]);

		const all = await threadInsights(id, author, ALL);
		expect(all.metrics.replies.value).toBe(2);
		expect(all.metrics.reactions.value).toBe(1);
		expect(all.metrics.follows.value).toBe(1);
		// Engagement over time: 0 at posting, all 4 by the end.
		expect(all.engagement[0]?.post).toBe(0);
		expect(all.engagement.at(-1)?.post).toBe(4);

		const followers = await threadInsights(id, author, {
			...ALL,
			audience: "followers",
		});
		expect(followers.metrics.replies.value).toBe(1);
		expect(followers.metrics.reactions.value).toBe(1);
		expect(followers.metrics.follows.value).toBe(0);

		const others = await threadInsights(id, author, {
			...ALL,
			audience: "others",
		});
		expect(others.metrics.replies.value).toBe(1);
		expect(others.metrics.follows.value).toBe(1);
	});

	test("a reply under a deleted comment does not count", async () => {
		const author = await user();
		const other = await user();
		const id = await threadAt(author, 5);
		const row = {
			authorId: other.userId,
			steamId: other.steamId,
			threadId: oid(id),
		};
		const top = await ForumCommentModel.create({ ...row, deleted: 1 });
		await ForumCommentModel.create({ ...row, parentId: top._id });
		const { metrics } = await threadInsights(id, author, ALL);
		expect(metrics.replies.value).toBe(0);
	});

	test("the typical thread needs 3 earlier threads at the same age", async () => {
		const author = await user();
		const readers = await Promise.all([user(), user(), user(), user()]);
		const earlier = [
			await threadAt(author, 100, "first"),
			await threadAt(author, 90, "second"),
		];
		const id = await threadAt(author, 10, "now");
		const none = await threadInsights(id, author, ALL);
		expect(none.typicalOf).toBe(0);
		expect(none.metrics.views.compare).toBeNull();

		earlier.push(await threadAt(author, 80, "third"));
		// One read each of the earlier threads in their first hour.
		await Promise.all(
			earlier.map(async (t) => {
				const created = (await ForumThreadModel.findById(t).lean())
					?.createdAt as Date;
				await recordThreadView(
					t,
					signedIn(readers[0] as User),
					new Date(created.getTime() + 30 * 60_000)
				);
			})
		);
		// Four readers of this one: well above the typical 1.
		await Promise.all(readers.map((r) => recordThreadView(id, signedIn(r))));
		const data = await threadInsights(id, author, ALL);
		expect(data.typicalOf).toBe(3);
		expect(data.metrics.views).toEqual({
			compare: "higher",
			typical: 1,
			value: 4,
		});
		expect(data.series[0]).toEqual({ hour: 0, post: 0, typical: 0 });
		expect(data.series.at(-1)?.post).toBe(4);
		expect(data.series.at(-1)?.typical).toBe(1);
	});
});
