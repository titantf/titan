// Reposts (#789): who may repost, pressing twice, undoing, the counts, what
// the author hears, and where a reposted post shows. A quote is in
// quotes.test.ts, the HTTP side in routes/social/reposts.routes.test.ts.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	BlockModel,
	DELETED,
	FollowModel,
	mongoose,
	NotificationModel,
	PostModel,
	WITH_REPOSTS,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { listFeed, listFeedAfter } from "./feed";
import { postInsights } from "./post-insights";
import { isShareable } from "./post-shares";
import { createPost, serializePosts } from "./posts";
import { setRepost } from "./reposts";

setupTestDb("reposts");
beforeEach(clearTestDatabase);

const { ObjectId } = mongoose.Types;
const HOUR = 3_600_000;

const viewer = async (name: string) => ({
	...(await player()),
	name,
	role: "user",
});
type Player = Awaited<ReturnType<typeof viewer>>;

const follow = (follower: Player, followee: Player) =>
	FollowModel.create({
		followeeId: followee.userId,
		followerId: follower.userId,
	});

/** A post `hoursAgo` old. */
async function postAt(author: Player, text: string, hoursAgo = 1) {
	const { postId } = await createPost(author, text);
	await PostModel.updateOne(
		{ _id: postId },
		{ createdAt: new Date(Date.now() - hoursAgo * HOUR) }
	);
	return postId;
}

const following = async (who: Player) =>
	(await listFeed({ limit: 20, scope: "following" }, who)).items;

const shown = async (postId: string, who: Player | null) => {
	const row = await PostModel.findById(postId).lean();
	const [post] = await serializePosts([row as never], who);
	return post;
};

const rowsOf = (postId: string) =>
	PostModel.countDocuments({ repostOfId: postId }).setOptions(WITH_REPOSTS);

const noticesTo = (who: Player) =>
	NotificationModel.find({
		recipientId: who.userId,
		type: "social.repost",
	}).lean();

describe("pressing repost", () => {
	test("twice, or at the same moment, is one repost and one notice", async () => {
		const author = await viewer("rp-op");
		const fan = await viewer("rp-fan");
		const postId = await postAt(author, "pass me on");
		const answers = await Promise.all(
			Array.from({ length: 4 }, () => setRepost(fan, postId, true))
		);
		expect(answers.every((answer) => answer.reposted)).toBe(true);
		expect(await setRepost(fan, postId, true)).toEqual({
			repostCount: 1,
			reposted: true,
		});
		expect(await rowsOf(postId)).toBe(1);
		const notices = await noticesTo(author);
		expect(notices).toHaveLength(1);
		expect(notices[0]).toMatchObject({
			message: "rp-fan reposted your post.",
			payload: { href: `/activity/${postId}` },
		});
	});

	test("undo takes it back, and a new repost uses the same row", async () => {
		const author = await viewer("un-op");
		const fan = await viewer("un-fan");
		const postId = await postAt(author, "on and off");
		const none = { repostCount: 0, reposted: false };
		expect(await setRepost(fan, postId, false)).toEqual(none);
		await setRepost(fan, postId, true);
		expect(await setRepost(fan, postId, false)).toEqual(none);
		expect(await setRepost(fan, postId, false)).toEqual(none);
		expect((await shown(postId, fan))?.reposted).toBe(false);
		expect((await setRepost(fan, postId, true)).repostCount).toBe(1);
		expect(await rowsOf(postId)).toBe(1);
		// Pressing on and off is not a way to ring the author again and again.
		expect(await noticesTo(author)).toHaveLength(1);
	});

	test("an id in capitals is the same post", async () => {
		const author = await viewer("cap-op");
		const fan = await viewer("cap-fan");
		const postId = await postAt(author, "written in capitals");
		await setRepost(fan, postId, true);
		expect(await setRepost(fan, postId.toUpperCase(), false)).toEqual({
			repostCount: 0,
			reposted: false,
		});
		expect((await shown(postId, fan))?.reposted).toBe(false);
		expect(await setRepost(fan, postId.toUpperCase(), true)).toEqual({
			repostCount: 1,
			reposted: true,
		});
		expect(await rowsOf(postId)).toBe(1);
		expect(await noticesTo(author)).toHaveLength(1);
	});

	test("your own post: counted, but no notice and nothing in its insights", async () => {
		const author = await viewer("own-op");
		const fan = await viewer("own-fan");
		const postId = await postAt(author, "once more");
		await setRepost(author, postId, true);
		expect(await noticesTo(author)).toHaveLength(0);
		await setRepost(fan, postId, true);
		expect((await shown(postId, null))?.repostCount).toBe(2);
		const insights = await postInsights(postId, author, {
			audience: "all",
			range: "since",
		});
		expect(insights.reposts).toBe(1);
		expect(insights.quotes).toBe(0);
	});

	test("the count and the viewer's own state are on the post", async () => {
		const author = await viewer("ct-op");
		const fans = [await viewer("ct-a"), await viewer("ct-b")] as const;
		const postId = await postAt(author, "count these");
		await setRepost(fans[0], postId, true);
		await setRepost(fans[1], postId, true);
		expect(await shown(postId, fans[0])).toMatchObject({
			canShare: true,
			repostCount: 2,
			reposted: true,
		});
		expect(await shown(postId, author)).toMatchObject({ reposted: false });
		expect(await shown(postId, null)).toMatchObject({
			canShare: false,
			repostCount: 2,
			reposted: false,
		});
	});
});

describe("who may repost", () => {
	test("whom the author lets reply, and the author", async () => {
		const author = await viewer("who-op");
		const fan = await viewer("who-fan");
		const stranger = await viewer("who-stranger");
		await follow(fan, author);
		const { postId } = await createPost(author, "followers", undefined, {
			replyAudience: "followers",
		});
		await expect(setRepost(stranger, postId, true)).rejects.toMatchObject({
			code: "SHARE_LIMITED",
			status: 403,
		});
		expect((await shown(postId, stranger))?.canShare).toBe(false);
		await setRepost(fan, postId, true);
		expect((await setRepost(author, postId, true)).repostCount).toBe(2);
	});

	test("a setting changed later still lets a repost be taken back", async () => {
		const author = await viewer("lt-op");
		const fan = await viewer("lt-fan");
		const postId = await postAt(author, "open at first");
		await setRepost(fan, postId, true);
		await PostModel.updateOne({ _id: postId }, { replyAudience: "followers" });
		expect((await setRepost(fan, postId, false)).repostCount).toBe(0);
		await expect(setRepost(fan, postId, true)).rejects.toMatchObject({
			code: "SHARE_LIMITED",
		});
	});

	test("nobody across a block, whoever set it", async () => {
		const author = await viewer("bl-op");
		const other = await viewer("bl-other");
		const postId = await postAt(author, "not for you");
		const mine = await postAt(other, "nor this one");
		await BlockModel.create({
			blockedId: other.userId,
			blockerId: author.userId,
		});
		const refused = { code: "BLOCKED", status: 403 };
		await expect(setRepost(other, postId, true)).rejects.toMatchObject(refused);
		await expect(setRepost(author, mine, true)).rejects.toMatchObject(refused);
	});

	test("not a removed, guild-only or guestbook post", async () => {
		const author = await viewer("no-op");
		const fan = await viewer("no-fan");
		const removed = await postAt(author, "removed");
		await PostModel.updateOne({ _id: removed }, { deleted: DELETED.author });
		const guildOnly = await postAt(author, "for the guild");
		await PostModel.updateOne(
			{ _id: guildOnly },
			{ guildId: new ObjectId(), guildOnly: true }
		);
		const hidden = { status: 404 };
		await expect(setRepost(fan, removed, true)).rejects.toMatchObject(hidden);
		await expect(setRepost(fan, guildOnly, true)).rejects.toMatchObject(hidden);
		const { postId: entry } = await createPost(author, "nice profile", {
			guestbookOfId: fan.userId,
			only: false,
		});
		await expect(setRepost(fan, entry, true)).rejects.toMatchObject({
			code: "NOT_SHAREABLE",
			status: 400,
		});
	});

	test("the kinds that stay where they are", () => {
		expect(isShareable({ kind: "user" })).toBe(true);
		expect(isShareable({ kind: "rare_drop" })).toBe(true);
		expect(isShareable({ kind: "patch" })).toBe(false);
		expect(isShareable({ kind: "page", pageType: "map" })).toBe(false);
		expect(isShareable({ guildOnly: true, kind: "user" })).toBe(false);
		expect(isShareable({ kind: "user", repostOfId: new ObjectId() })).toBe(
			false
		);
	});
});

describe("in the feeds", () => {
	test("followers get the post, once, at the newest repost", async () => {
		const author = await viewer("fd-op");
		const first = await viewer("fd-first");
		const second = await viewer("fd-second");
		const reader = await viewer("fd-reader");
		await follow(reader, first);
		await follow(reader, second);
		const postId = await postAt(author, "old but good", 5);
		const between = await postAt(first, "something newer", 2);
		expect((await following(reader)).map((post) => post.id)).toEqual([between]);
		await setRepost(first, postId, true);
		await PostModel.updateOne(
			{ authorId: first.userId, repostOfId: postId },
			{ createdAt: new Date(Date.now() - HOUR) }
		);
		await setRepost(second, postId, true);
		const items = await following(reader);
		expect(items.map((post) => post.id)).toEqual([postId, between]);
		expect(items[0]).toMatchObject({
			author: { id: author.id },
			html: expect.stringContaining("old but good"),
			repost: { by: { id: second.id } },
		});
		expect(items[1]?.repost).toBeUndefined();
	});

	test("the reposter's profile shows it, the author's keeps the plain post", async () => {
		const author = await viewer("pf-op");
		const fan = await viewer("pf-fan");
		const postId = await postAt(author, "on two profiles");
		await setRepost(fan, postId, true);
		const timeline = async (who: Player) =>
			(await listFeed({ authorId: who.id, limit: 20 }, null)).items;
		const [theirs] = await timeline(fan);
		expect(theirs).toMatchObject({
			id: postId,
			repost: { by: { id: fan.id } },
		});
		const [plain] = await timeline(author);
		expect(plain?.id).toBe(postId);
		expect(plain?.repost).toBeUndefined();
	});

	test("polling brings a new repost, and goes on from one", async () => {
		const author = await viewer("pl-op");
		const fan = await viewer("pl-fan");
		const reader = await viewer("pl-reader");
		await follow(reader, fan);
		const postId = await postAt(author, "found later", 5);
		const anchor = await postAt(fan, "read already", 2);
		await setRepost(fan, postId, true);
		const scope = { scope: "following" } as const;
		const after = async (id: string) =>
			(await listFeedAfter(id, scope, reader)).items;
		const [fresh] = await after(anchor);
		expect(fresh?.id).toBe(postId);
		const repostId = fresh?.repost?.id ?? "";
		expect(await after(repostId)).toEqual([]);
		// Taken back while the feed is open: it still knows where it was.
		await setRepost(fan, postId, false);
		expect(await after(repostId)).toEqual([]);
	});

	test("a repost never shows a post the reader could not open", async () => {
		const author = await viewer("pr-op");
		const fan = await viewer("pr-fan");
		const reader = await viewer("pr-reader");
		await follow(reader, fan);
		const texts = ["removed later", "kept to a guild later"];
		const [removed, guildOnly] = await Promise.all(
			texts.map((text) => postAt(author, text))
		);
		await setRepost(fan, removed ?? "", true);
		await setRepost(fan, guildOnly ?? "", true);
		expect(await following(reader)).toHaveLength(2);
		await PostModel.updateOne({ _id: removed }, { deleted: DELETED.author });
		await PostModel.updateOne(
			{ _id: guildOnly },
			{ guildId: new ObjectId(), guildOnly: true }
		);
		for (const who of [reader, null]) {
			// biome-ignore lint/performance/noAwaitInLoops: one reader after another
			const page = await listFeed({ authorId: fan.id, limit: 20 }, who);
			expect(page.items).toEqual([]);
		}
		expect(await following(reader)).toEqual([]);
	});

	test("nor one by a player the reader blocked", async () => {
		const author = await viewer("pb-op");
		const fan = await viewer("pb-fan");
		const reader = await viewer("pb-reader");
		await follow(reader, fan);
		const postId = await postAt(author, "by someone blocked");
		await setRepost(fan, postId, true);
		expect(await following(reader)).toHaveLength(1);
		await BlockModel.create({
			blockedId: author.userId,
			blockerId: reader.userId,
		});
		expect(await following(reader)).toEqual([]);
	});
});
