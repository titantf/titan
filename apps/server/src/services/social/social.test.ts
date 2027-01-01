// Social package business logic tests. Run against the local replica set:
//   cd apps/server && bun test src/services/social
// Services are free of lib/http and the server env, so they import statically.
import { describe, expect, test } from "bun:test";
import {
	LedgerEntryModel,
	NotificationModel,
	PostLikeModel,
	PostModel,
	ProfileModel,
} from "@hype/db";

import { calculateLevel } from "../core/level";
import { failOnCall } from "../market/testing/failpoint";
import { ACTIVITY_WEIGHTS, activityScore } from "./activity-score";
import { createBlog, getBlog, recordBlogView } from "./blog";
import { addComment, setCommentLike } from "./comments";
import { estimateReadingTime } from "./content-common";
import { claimDaily, nextStreak } from "./daily";
import { rewardTemperatureOfLove } from "./love";
import { extractMentions } from "./notify";
import { setPostLike } from "./post-reactions";
import { createPost, deletePost } from "./posts";
import { presenceOf } from "./profiles";
import { makeUser, registerSocialSuite } from "./social.fixtures";
import {
	describeSystemPost,
	ordinal,
	parseLegacyPostPayload,
} from "./system-posts";

const gemsOf = async (id: string) =>
	(await ProfileModel.findOne({ userId: id }).lean())?.gems ?? 0;

registerSocialSuite();

describe("pure rules", () => {
	test("CalculateLevel", () => {
		expect(calculateLevel(0)).toBe(1);
		expect(calculateLevel(999)).toBe(1);
		expect(calculateLevel(5000)).toBe(5);
		expect(calculateLevel(25_000)).toBe(25);
		expect(calculateLevel(44_999)).toBe(25);
		expect(calculateLevel(45_000)).toBe(26);
	});

	test("activity streak wraps 7 → 1", () => {
		expect(nextStreak(0)).toBe(1);
		expect(nextStreak(6)).toBe(7);
		expect(nextStreak(7)).toBe(1);
	});

	test("legacy payload parsing + descriptions", () => {
		const winner = parseLegacyPostPayload(
			"lottery_winner",
			"0////12.5////42////7"
		);
		expect(winner).toEqual({
			lotteryId: "42",
			sumCents: 1250,
			ticket: 7,
		});
		const d = describeSystemPost("lottery_winner", winner, { postId: "a" });
		expect(d?.title).toBe("Nobody has won Lottery 42 that is worth $12.5!");
		expect(
			describeSystemPost(
				"safe_status",
				parseLegacyPostPayload("safe_status", "3////100////25"),
				{ postId: "a" }
			)?.title
		).toBe("The 3rd safe currently has $100");
		expect(ordinal(11)).toBe("11th");
		expect(ordinal(22)).toBe("22nd");
	});

	test("mentions use the legacy regex and are bounded", () => {
		expect(extractMentions("hi @Bob and @bob, mail a@b.c @123")).toEqual([
			"bob",
			"123",
		]);
	});

	test("activity score weights", () => {
		const zero = Object.fromEntries(
			Object.keys(ACTIVITY_WEIGHTS).map((k) => [k, 0])
		) as Parameters<typeof activityScore>[0];
		expect(
			activityScore({ ...zero, comments: 3, postLikes: 1, posts: 2 })
		).toBe(28);
	});

	test("presence", () => {
		expect(presenceOf({ status: "SG - Titan #1" }).state).toBe("playing");
		expect(presenceOf({ lastSeenWebAt: new Date(), status: "Web" }).state).toBe(
			"online"
		);
		expect(presenceOf({ status: "1600000000" }).state).toBe("offline");
	});

	test("reading time", () => {
		expect(estimateReadingTime("word ".repeat(450))).toBe("2m");
		expect(estimateReadingTime("word ".repeat(100))).toBe("30 sec");
	});
});

describe("daily rewards", () => {
	test("concurrent like claims pay exactly once", async () => {
		const u = await makeUser("liker");
		const results = await Promise.allSettled(
			Array.from({ length: 10 }, () => claimDaily(u.id, "like"))
		);
		const paid = results.filter(
			(r) => r.status === "fulfilled" && r.value !== null
		);
		expect(paid.length).toBe(1);
		expect(await gemsOf(u.id)).toBe(1);
		expect(await claimDaily(u.id, "like")).toBeNull();
	});

	test("post streak: gems = streak before increment * 10", async () => {
		const u = await makeUser("poster", { activityStreak: 3 });
		const reward = await claimDaily(u.id, "post");
		expect(reward).toEqual({ gems: 30, streak: 4, task: "post" });
		expect(await gemsOf(u.id)).toBe(30);
		const later = new Date(Date.now() + 86_400_001);
		const again = await claimDaily(u.id, "post", { now: later });
		expect(again?.gems).toBe(40);
	});
});

describe("feed", () => {
	test("createPost rewards the daily post and rejects duplicates", async () => {
		const u = await makeUser("author", { activityStreak: 1 });
		const first = await createPost(u, "hello world");
		expect(first.reward?.gems).toBe(10);
		await expect(createPost(u, "hello world")).rejects.toMatchObject({
			code: "DUPLICATE_POST",
		});
		const second = await createPost(u, "another one");
		expect(second.reward).toBeNull();
	});

	test("parallel likes from one user count once; unlike decrements", async () => {
		const author = await makeUser("a");
		const fan = await makeUser("fan");
		const { postId } = await createPost(author, "like me");
		const results = await Promise.allSettled(
			Array.from({ length: 8 }, () => setPostLike(fan, postId, true))
		);
		expect(results.every((r) => r.status === "fulfilled")).toBe(true);
		const post = await PostModel.findById(postId).lean();
		expect(post?.likeCount).toBe(1);
		expect(await PostLikeModel.countDocuments({ postId })).toBe(1);
		expect(
			await NotificationModel.countDocuments({ type: "social.like" })
		).toBe(1);
		const off = await setPostLike(fan, postId, false);
		expect(off.likeCount).toBe(0);
		// like → unlike → like does not re-notify (anti spam)
		await setPostLike(fan, postId, true);
		expect(
			await NotificationModel.countDocuments({ type: "social.like" })
		).toBe(1);
	});

	test("comments: counter, subscriber notification, delete permissions", async () => {
		const author = await makeUser("op");
		const other = await makeUser("replier");
		const stranger = await makeUser("stranger");
		const { postId } = await createPost(author, "discuss");
		const { comment, reward } = await addComment(other, postId, "nice @op");
		expect(reward?.gems).toBe(3);
		expect((await PostModel.findById(postId).lean())?.commentCount).toBe(1);
		expect(
			await NotificationModel.countDocuments({
				recipientId: author.id,
				type: "social.comment",
			})
		).toBe(1);
		expect(comment.canDelete).toBe(true);
		await expect(deletePost(stranger, postId)).rejects.toMatchObject({
			status: 403,
		});
		expect(await deletePost(author, postId)).toBe(1);
	});
});

describe("temperature of love job", () => {
	test("pays 5 gems per like once, idempotent on re-run", async () => {
		const author = await makeUser("loved");
		const fans = await Promise.all([makeUser("f1"), makeUser("f2")]);
		const { postId } = await createPost(author, "love");
		const before = await gemsOf(author.id);
		for (const fan of fans) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential setup
			await setPostLike(fan, postId, true);
		}
		const [a, b] = await Promise.all([
			rewardTemperatureOfLove(),
			rewardTemperatureOfLove(),
		]);
		expect(a.gems + b.gems).toBe(10);
		const again = await rewardTemperatureOfLove();
		expect(again.gems).toBe(0);
		expect(await gemsOf(author.id)).toBe(before + 10);
	});

	test("an author who cannot be paid does not keep back the gems of the next (#4033)", async () => {
		const fan = await makeUser("love-fan");
		const authors = [await makeUser("love-a"), await makeUser("love-b")];
		for (const author of authors) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential setup
			const { postId } = await createPost(author, "love");
			await setPostLike(fan, postId, true);
		}
		const gems = async () => {
			const each = await Promise.all(authors.map(({ id }) => gemsOf(id)));
			return each.reduce((sum, n) => sum + n, 0);
		};
		const before = await gems();
		const armed = failOnCall(LedgerEntryModel, "insertMany");
		try {
			await expect(rewardTemperatureOfLove()).rejects.toThrow(
				"1 authors did not get their gems"
			);
		} finally {
			armed.restore();
		}
		expect(await gems()).toBe(before + 5);
		// One like is "1 post like", and the notice opens the gems (#6679).
		const notice = await NotificationModel.findOne({
			recipientId: { $in: authors.map(({ id }) => id) },
			type: "social.temperature_of_love",
		}).lean();
		expect(notice?.message).toContain("5 gems for 1 post like. Spread");
		expect(notice?.payload).toMatchObject({ href: "/bank/history" });
		expect(await rewardTemperatureOfLove()).toMatchObject({ gems: 5 });
		expect(await gems()).toBe(before + 10);
	});
});

describe("comment likes", () => {
	test("parallel comment likes count once and stay idempotent", async () => {
		const author = await makeUser("c-op");
		const fan = await makeUser("c-fan");
		const { postId } = await createPost(author, "comment like target");
		const { comment } = await addComment(author, postId, "like this comment");
		const results = await Promise.all(
			Array.from({ length: 6 }, () => setCommentLike(fan, comment.id, true))
		);
		expect(results.every((r) => r.likeCount === 1)).toBe(true);
		expect((await setCommentLike(fan, comment.id, false)).likeCount).toBe(0);
		expect((await setCommentLike(fan, comment.id, false)).likeCount).toBe(0);
	});
});

describe("blog views", () => {
	test("detail reads are pure; POST view counts once per reader", async () => {
		const editor = await makeUser("editor", {});
		const reader = await makeUser("reader");
		const id = await createBlog(editor, {
			banner: "",
			content: "# News",
			pinned: false,
			title: "News",
			visible: true,
		});
		await getBlog(id, reader, false);
		await getBlog(id, reader, false);
		expect((await getBlog(id, null, false)).viewCount).toBe(0);
		const counts = await Promise.all(
			Array.from({ length: 5 }, () => recordBlogView(id, reader))
		);
		expect(Math.max(...counts)).toBe(1);
		expect(await recordBlogView(id, null)).toBe(1);
		expect(await recordBlogView(id, editor)).toBe(2);
		// The publish created exactly one feed announcement.
		expect(await PostModel.countDocuments({ kind: "blog", refId: id })).toBe(1);
	});
});
