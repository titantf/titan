// Forum business-logic tests against the local replica set (throwaway db).
// Run: cd apps/server && bun test src/services/forum
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	createDb,
	EmoteModel,
	ForumCategoryModel,
	ForumCommentModel,
	ForumTagModel,
	ForumThreadModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	PollModel,
	PostModel,
	ProfileModel,
	UserModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import {
	COMMENT_HTML_MAX_ENTRIES,
	COMMENT_HTML_TTL_MS,
	clearCommentHtmlCache,
	commentHtmlCacheSize,
	createComment,
	renderCommentHtml,
	toggleCommentLike,
} from "./comments";
import { getThreadDetail } from "./detail";
import { listThreads } from "./feeds";
import {
	EMPTY_RENDER_CONTEXT,
	type RenderContext,
	renderForumMarkdown,
} from "./format";
import { reindexForum } from "./maintenance";
import { votePoll } from "./polls";
import { toggleReaction } from "./reactions";
import { claimDailyForumReward } from "./rewards";
import type { Viewer } from "./shared";
import { createThread, recordView } from "./threads";
import { decayTrending } from "./trending";

const DATABASE_URL = SERVER_TEST_DB_URL;

let seq = 0;
async function makeUser(
	role = "user"
): Promise<Viewer & { steamId: string; name: string }> {
	seq += 1;
	const steamId = String(76_561_198_000_000_000n + BigInt(seq));
	const name = `user${seq}`;
	const userId = new mongoose.Types.ObjectId();
	await UserModel.create({
		_id: userId,
		email: `${steamId}@steam.invalid`,
		name,
		role,
		steamId,
	});
	await ProfileModel.create({ name, steamId, userId });
	return { id: String(userId), name, role, steamId };
}

const gemsOf = async (userId: string) =>
	(await ProfileModel.findOne({ userId }).lean())?.gems ?? 0;

beforeAll(async () => {
	await createDb({ DATABASE_URL, NODE_ENV: "test" });
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("daily forum rewards", () => {
	test("parallel claims pay out exactly once", async () => {
		const u = await makeUser();
		const results = await Promise.allSettled(
			Array.from({ length: 10 }, () =>
				claimDailyForumReward(u.id, "forumThread")
			)
		);
		const paid = results.filter(
			(r) => r.status === "fulfilled" && r.value.gems > 0
		);
		expect(paid).toHaveLength(1);
		expect(await gemsOf(u.id)).toBe(20);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "progression.daily.forumThread",
				userId: u.id,
			})
		).toBe(1);
	});

	test("comment (3) and react (2) rewards; not again within 24h", async () => {
		const u = await makeUser();
		expect((await claimDailyForumReward(u.id, "forumComment")).gems).toBe(3);
		expect((await claimDailyForumReward(u.id, "forumReact")).gems).toBe(2);
		expect((await claimDailyForumReward(u.id, "forumComment")).gems).toBe(0);
		await ProfileModel.updateOne(
			{ userId: u.id },
			{ $set: { "daily.forumComment": new Date(Date.now() - 86_401_000) } }
		);
		expect((await claimDailyForumReward(u.id, "forumComment")).gems).toBe(3);
		expect(await gemsOf(u.id)).toBe(8);
	});
});

describe("threads", () => {
	test("parallel thread creation rewards 20 gems once", async () => {
		const u = await makeUser();
		const created = await Promise.all(
			Array.from({ length: 4 }, (_, i) =>
				createThread(u, { message: `body ${i}`, tagIds: [], title: `t${i}` })
			)
		);
		expect(created.filter((c) => c.reward.gems === 20)).toHaveLength(1);
		expect(await gemsOf(u.id)).toBe(20);
	});

	test("a new thread is in the activity feed", async () => {
		const u = await makeUser();
		const { id } = await createThread(u, {
			message: "m",
			tagIds: [],
			title: "Best spots",
		});
		const posts = await PostModel.find({
			authorId: u.id,
			kind: "thread_new",
		}).lean();
		expect(posts.map(({ payload }) => payload)).toEqual([
			{ count: 1, things: [{ id, name: "Best spots" }], total: 1 },
		]);
	});

	test("non-admins cannot lock/pin", async () => {
		const u = await makeUser();
		await expect(
			createThread(u, { message: "m", pinned: true, tagIds: [], title: "x" })
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		const admin = await makeUser("admin");
		const { id } = await createThread(admin, {
			message: "m",
			pinned: true,
			tagIds: [],
			title: "pinned",
		});
		const page = await listThreads({ feed: "new" });
		expect(page.items.some((t) => t.id === id)).toBe(false); // new feed excludes pinned
	});

	test("unique views: +1 view, +5 score once", async () => {
		const author = await makeUser();
		const viewer = await makeUser();
		const { id } = await createThread(author, {
			message: "m",
			tagIds: [],
			title: "views",
		});
		const results = await Promise.all(
			Array.from({ length: 5 }, () => recordView(viewer, id))
		);
		expect(results.filter((r) => r.counted)).toHaveLength(1);
		const t = await ForumThreadModel.findById(id).lean();
		expect(t?.viewCount).toBe(1);
		expect(t?.score).toBe(5);
	});

	test("feeds page by cursor without gaps or duplicates", async () => {
		const u = await makeUser();
		const tag = new mongoose.Types.ObjectId();
		await ForumCategoryModel.create({ _id: tag, name: `cursor-${seq}` });
		await Promise.all(
			Array.from({ length: 7 }, (_, i) =>
				createThread(u, {
					message: `needle cursor body ${i}`,
					tagIds: [String(tag)],
					title: `cursor ${i}`,
				})
			)
		);
		/** Walk every page of a feed (pages are inherently sequential). */
		const walk = async (
			feed: "new" | "recent" | "top" | "trending",
			cursor?: string,
			depth = 0
		): Promise<string[]> => {
			const page = await listThreads({
				category: String(tag),
				cursor,
				feed,
				limit: 3,
			});
			const ids = page.items.map((t) => t.id);
			return page.nextCursor && depth < 10
				? [...ids, ...(await walk(feed, page.nextCursor, depth + 1))]
				: ids;
		};
		const feeds = ["new", "recent", "top", "trending"] as const;
		for (const seen of await Promise.all(feeds.map((feed) => walk(feed)))) {
			expect(seen).toHaveLength(7);
			expect(new Set(seen).size).toBe(7);
		}
		// search combines its $or with the cursor's $or
		const first = await listThreads({
			feed: "search",
			limit: 4,
			q: "needle cursor",
		});
		expect(first.items).toHaveLength(4);
		const second = await listThreads({
			cursor: first.nextCursor ?? undefined,
			feed: "search",
			limit: 4,
			q: "needle cursor",
		});
		expect(second.items).toHaveLength(3);
		expect(second.nextCursor).toBeNull();
	});
});

describe("polls", () => {
	test("one vote per user under concurrency, option must belong to poll, expiry enforced", async () => {
		const author = await makeUser();
		const voter = await makeUser();
		const { id } = await createThread(author, {
			message: "poll",
			poll: { length: 0, options: ["a", "b"], question: "q?" },
			tagIds: [],
			title: "poll",
		});
		const other = await createThread(author, {
			message: "poll2",
			poll: { length: 60, options: ["x", "y"], question: "q2?" },
			tagIds: [],
			title: "poll2",
		});
		const detail = await getThreadDetail(id, voter);
		const otherDetail = await getThreadDetail(other.id, voter);
		const optionA = detail.poll?.options[0]?.id ?? "";
		const foreign = otherDetail.poll?.options[0]?.id ?? "";

		await expect(votePoll(voter, id, foreign)).rejects.toMatchObject({
			code: "INVALID_OPTION",
		});

		const results = await Promise.allSettled(
			Array.from({ length: 8 }, () => votePoll(voter, id, optionA))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		const view = await getThreadDetail(id, voter);
		expect(view.poll?.totalVotes).toBe(1);
		expect(view.poll?.myVote).toBe(optionA);
		const thread = await ForumThreadModel.findById(id).lean();
		expect(thread?.score).toBe(1);

		await PollModel.updateOne(
			{ _id: otherDetail.poll?.id },
			{ $set: { createdAt: new Date(Date.now() - 120_000) } }
		);
		await expect(votePoll(voter, other.id, foreign)).rejects.toMatchObject({
			code: "POLL_EXPIRED",
		});
	});
});

describe("comments, reactions and likes", () => {
	test("comment flow: score +15, reply count, replies, notifications, lock", async () => {
		const author = await makeUser();
		const commenter = await makeUser();
		const { id } = await createThread(author, {
			message: "hello",
			tagIds: [],
			title: "comments",
		});
		const first = await createComment(commenter, id, { content: "first!" });
		expect(first.reward.gems).toBe(3);
		const reply = await createComment(author, id, {
			content: `!reply ${first.comment.id} thanks`,
		});
		expect(reply.comment.parentId).toBe(first.comment.id);

		const thread = await ForumThreadModel.findById(id).lean();
		expect(thread?.commentCount).toBe(2);
		expect(thread?.score).toBe(30);
		// author subscribed on create → notified of the first comment;
		// commenter auto-subscribed → gets the reply notification only once.
		expect(
			await NotificationModel.countDocuments({ recipientId: author.id })
		).toBe(1);
		expect(
			await NotificationModel.countDocuments({
				recipientId: commenter.id,
				type: "forum.reply",
			})
		).toBe(1);

		const like1 = await toggleCommentLike(author, first.comment.id);
		const like2 = await toggleCommentLike(author, first.comment.id);
		const like3 = await toggleCommentLike(author, first.comment.id);
		expect([like1.liked, like2.liked, like3.liked]).toEqual([
			true,
			false,
			true,
		]);
		expect(like3.likes).toBe(1);
		expect(
			await NotificationModel.countDocuments({
				recipientId: commenter.id,
				type: "forum.comment.like",
			})
		).toBe(1); // no spam from toggling

		await ForumThreadModel.updateOne({ _id: id }, { $set: { locked: true } });
		await expect(
			createComment(commenter, id, { content: "late" })
		).rejects.toMatchObject({ code: "THREAD_LOCKED" });
	});

	test("reaction toggle does not inflate trending score", async () => {
		const author = await makeUser();
		const reactor = await makeUser();
		const emoteId = new mongoose.Types.ObjectId();
		await EmoteModel.create({
			_id: emoteId,
			creatorId: author.id,
			image: "https://x/e.png",
			name: "pog",
			steamId: author.steamId,
		});
		const { id } = await createThread(author, {
			message: "react",
			tagIds: [],
			title: "react",
		});
		const on = await toggleReaction(reactor, id, String(emoteId));
		expect(on.reacted).toBe(true);
		expect(on.reward?.gems).toBe(2);
		expect(on.reactions[0]?.count).toBe(1);
		const off = await toggleReaction(reactor, id, String(emoteId));
		expect(off.reacted).toBe(false);
		const t = await ForumThreadModel.findById(id).lean();
		expect(t?.reactionCount).toBe(0);
		expect(Math.abs(t?.score ?? 1)).toBeLessThan(1e-9);
	});
});

describe("jobs", () => {
	test("trending decay: -2.5, clamp at 0, once per slot", async () => {
		const u = await makeUser();
		const { id } = await createThread(u, {
			message: "d",
			tagIds: [],
			title: "d",
		});
		await ForumThreadModel.updateMany({}, { $set: { score: 0 } });
		await ForumThreadModel.updateOne({ _id: id }, { $set: { score: 3 } });
		const now = new Date("2030-01-01T00:00:00Z");
		expect((await decayTrending(now)).skipped).toBe(false);
		expect((await ForumThreadModel.findById(id).lean())?.score).toBe(0.5);
		expect((await decayTrending(now)).skipped).toBe(true);
		await decayTrending(new Date("2030-01-01T00:30:00Z"));
		expect((await ForumThreadModel.findById(id).lean())?.score).toBe(0);
	});

	test("reindex rebuilds counters", async () => {
		const u = await makeUser();
		const { id } = await createThread(u, {
			message: "r",
			tagIds: [],
			title: "r",
		});
		await createComment(u, id, { content: "c" });
		await ForumThreadModel.updateOne(
			{ _id: id },
			{ $set: { commentCount: 99, viewCount: 42 } }
		);
		await reindexForum();
		const t = await ForumThreadModel.findById(id).lean();
		expect(t?.commentCount).toBe(1);
		expect(t?.viewCount).toBe(0);
		expect(await ForumCommentModel.countDocuments({ threadId: id })).toBe(1);
	});

	test("an imported thread tagged only in forum_tags shows in its category after the reindex", async () => {
		// The legacy import writes forum_tags but leaves the tagIds cache
		// empty; category feeds read tagIds, so they stay empty until the
		// forum-reindex job runs (prod, 9 Dec 2026).
		const u = await makeUser();
		const category = new mongoose.Types.ObjectId();
		await ForumCategoryModel.create({ _id: category, name: `imported-${seq}` });
		const { id } = await createThread(u, {
			message: "imported",
			tagIds: [],
			title: "imported",
		});
		await ForumTagModel.create({ categoryId: category, threadId: id });
		const feeds = ["new", "recent", "top", "trending"] as const;
		const inCategory = async () =>
			Promise.all(
				feeds.map(async (feed) =>
					(await listThreads({ category: String(category), feed })).items.map(
						(t) => t.id
					)
				)
			);
		expect(await inCategory()).toEqual([[], [], [], []]);
		await reindexForum();
		expect((await ForumThreadModel.findById(id).lean())?.tagIds).toEqual([
			category,
		]);
		expect(await inCategory()).toEqual([[id], [id], [id], [id]]);
	});
});

describe("formatting", () => {
	test("escapes HTML and renders custom tags safely", () => {
		const html = renderForumMarkdown(
			"<script>alert(1)</script> [color: red]hi[/color] [spoiler]s[/spoiler] [video]https://youtu.be/dQw4w9WgXcQ[/video] <img src=x onerror=alert(1)> [x](javascript:alert(1))"
		);
		expect(html).not.toContain("<script");
		expect(html).not.toContain("<img src=x"); // raw HTML is escaped to text
		expect(html).not.toContain('href="javascript');
		expect(html).toContain('class="fm-color-red"');
		expect(html).toContain('class="fm-spoiler"');
		expect(html).toContain(
			"https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
		);
	});

	test("comment HTML is the pipeline's output, memoised per comment for the TTL and bounded", () => {
		clearCommentHtmlCache();
		const comment = {
			_id: new mongoose.Types.ObjectId(),
			createdAt: new Date(Date.UTC(2026, 0, 1)),
			message: "hi :wave: <script>alert(1)</script>",
		};
		const withEmote = {
			emotes: new Map([
				[
					"wave",
					{
						_id: new mongoose.Types.ObjectId(),
						image: "https://cdn.example.com/wave.png",
						name: "wave",
					},
				],
			]),
		} as unknown as RenderContext;
		const now = Date.now();
		const first = renderCommentHtml(comment, EMPTY_RENDER_CONTEXT, now);
		expect(first).toBe(
			renderForumMarkdown(comment.message, EMPTY_RENDER_CONTEXT)
		);
		expect(first).not.toContain("<script");
		// Within the TTL the cached rendering is served (no emote yet)…
		expect(renderCommentHtml(comment, withEmote, now + 1000)).toBe(first);
		// …after it the comment is rendered again with the current context.
		const later = renderCommentHtml(
			comment,
			withEmote,
			now + COMMENT_HTML_TTL_MS + 1
		);
		expect(later).toBe(renderForumMarkdown(comment.message, withEmote));
		expect(later).not.toBe(first);
		// Bounded: the oldest renderings make room.
		for (let i = 0; i < COMMENT_HTML_MAX_ENTRIES + 50; i += 1) {
			renderCommentHtml(
				{ ...comment, _id: new mongoose.Types.ObjectId() },
				EMPTY_RENDER_CONTEXT,
				now
			);
		}
		expect(commentHtmlCacheSize()).toBe(COMMENT_HTML_MAX_ENTRIES);
		clearCommentHtmlCache();
	});
});
