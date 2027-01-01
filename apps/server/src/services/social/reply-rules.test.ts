// Post options (#788): who may reply to a post, replies held for the
// author's approval, and the author changing both later.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
	FollowModel,
	mongoose,
	NotificationModel,
	PendingReplyModel,
	PostModel,
	ReplyModel,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { setBlock } from "./blocks";
import { listComments, listCommentsPage } from "./comment-list";
import { addComment, deleteComment } from "./comments";
import { approveReply, dropReply } from "./pending-replies";
import { createPost, serializePosts, setPostOptions } from "./posts";

setupTestDb("reply-rules");
beforeEach(clearTestDatabase);

const viewer = async (name: string) => ({
	...(await player()),
	name,
	role: "user",
});

const follow = (follower: { id: string }, followee: { id: string }) =>
	FollowModel.create({
		followeeId: new mongoose.Types.ObjectId(followee.id),
		followerId: new mongoose.Types.ObjectId(follower.id),
	});

const rulesFor = async (postId: string, who: { id: string } | null) =>
	(await listCommentsPage(postId, who as never)).rules;

describe("who can reply and quote", () => {
	test("anyone by default; the setting is left out of the row", async () => {
		const author = await viewer("open-op");
		const stranger = await viewer("open-stranger");
		const { postId } = await createPost(author, "open to all");
		const row = await PostModel.findById(postId).lean();
		expect(row?.replyAudience).toBeUndefined();
		expect(row?.approveReplies).toBeUndefined();
		await addComment(stranger, postId, "hi");
		expect((await rulesFor(postId, stranger)).canReply).toBe(true);
		expect((await rulesFor(postId, null)).canReply).toBe(false);
	});

	test("followers only: a stranger is refused, a follower gets in", async () => {
		const author = await viewer("fol-op");
		const fan = await viewer("fol-fan");
		const stranger = await viewer("fol-stranger");
		await follow(fan, author);
		const { postId } = await createPost(author, "followers", undefined, {
			replyAudience: "followers",
		});
		await expect(
			addComment(stranger, postId, "let me in")
		).rejects.toMatchObject({ code: "REPLY_LIMITED", status: 403 });
		await addComment(fan, postId, "in");
		await addComment(author, postId, "the author always can");
		expect((await listComments(postId, null)).length).toBe(2);
		const [asStranger] = await serializePosts(
			[(await PostModel.findById(postId).lean()) as never],
			stranger
		);
		expect(asStranger?.canReply).toBe(false);
		expect(asStranger?.replyAudience).toBe("followers");
		expect((await rulesFor(postId, fan)).canReply).toBe(true);
	});

	test("profiles the author follows, and profiles the post mentions", async () => {
		const author = await viewer("fing-op");
		const friend = await viewer("fing-friend");
		const fan = await viewer("fing-fan");
		await follow(author, friend);
		await follow(fan, author);
		const { postId } = await createPost(author, "picked", undefined, {
			replyAudience: "following",
		});
		await addComment(friend, postId, "yes");
		// Following the author is not enough here.
		await expect(addComment(fan, postId, "no")).rejects.toMatchObject({
			status: 403,
		});

		const { postId: named } = await createPost(
			author,
			`only you @${fan.steamId}`,
			undefined,
			{ replyAudience: "mentioned" }
		);
		await addComment(fan, named, "here");
		await expect(addComment(friend, named, "me too")).rejects.toMatchObject({
			status: 403,
		});
	});
});

describe("the patch notes archive (#1421)", () => {
	test("nobody comments on a patch note; a blog post takes comments", async () => {
		const reader = await viewer("archive-reader");
		const [patch, blog] = await PostModel.create([
			{ kind: "patch" },
			{ kind: "blog" },
		]);
		const patchPost = String(patch?._id);
		const blogPost = String(blog?._id);
		await expect(addComment(reader, patchPost, "hi")).rejects.toMatchObject({
			code: "PATCH_NOTES_ARCHIVED",
			status: 403,
		});
		expect(await rulesFor(patchPost, reader)).toMatchObject({
			canReply: false,
			closed: true,
		});
		await addComment(reader, blogPost, "hi");
		expect(await rulesFor(blogPost, reader)).toMatchObject({
			canReply: true,
			closed: false,
		});
	});
});

describe("review and approve replies", () => {
	test("a held reply shows to its writer and the author only, then comes in on approval", async () => {
		const author = await viewer("held-op");
		const writer = await viewer("held-writer");
		const other = await viewer("held-other");
		const { postId } = await createPost(author, "reviewed", undefined, {
			approveReplies: true,
		});
		const { comment, reward } = await addComment(writer, postId, "wait for me");
		expect(comment.awaitingApproval).toBe(true);
		expect(reward).toBeNull();
		// The author's notification opens the post at the reply that waits.
		const asked = await NotificationModel.findOne({
			title: "Reply to approve",
		}).lean();
		expect(asked?.payload).toMatchObject({
			href: `/activity/${postId}#comment-${comment.id}`,
		});
		expect(await ReplyModel.countDocuments({ postId })).toBe(0);
		expect((await PostModel.findById(postId).lean())?.commentCount).toBe(0);

		const seenBy = async (who: { id: string } | null) =>
			(await listCommentsPage(postId, who as never)).items.map(
				(c) => c.message
			);
		expect(await seenBy(writer)).toEqual(["wait for me"]);
		expect(await seenBy(author)).toEqual(["wait for me"]);
		expect(await seenBy(other)).toEqual([]);
		expect(await seenBy(null)).toEqual([]);
		expect((await rulesFor(postId, author)).reviewsReplies).toBe(true);

		// Only the author approves; a second press finds it handled.
		await expect(approveReply(other, comment.id)).rejects.toMatchObject({
			status: 403,
		});
		const approved = await approveReply(author, comment.id);
		expect(approved.awaitingApproval).toBeUndefined();
		expect(approved.author.id).toBe(writer.id);
		await expect(approveReply(author, comment.id)).rejects.toMatchObject({
			status: 404,
		});
		expect(await seenBy(other)).toEqual(["wait for me"]);
		expect((await PostModel.findById(postId).lean())?.commentCount).toBe(1);
		expect(await PendingReplyModel.countDocuments()).toBe(0);
	});

	test("an approval that fails leaves the reply waiting (#4314)", async () => {
		const author = await viewer("retry-op");
		const writer = await viewer("retry-writer");
		const { postId } = await createPost(author, "reviewed", undefined, {
			approveReplies: true,
		});
		const { comment } = await addComment(writer, postId, "do not lose me");
		const broken = spyOn(ReplyModel, "create").mockImplementationOnce((() =>
			Promise.reject(new Error("no connection"))) as never);
		try {
			await expect(approveReply(author, comment.id)).rejects.toThrow(
				"no connection"
			);
		} finally {
			broken.mockRestore();
		}
		expect(await PendingReplyModel.countDocuments({ postId })).toBe(1);
		expect(await ReplyModel.countDocuments({ postId })).toBe(0);

		const approved = await approveReply(author, comment.id);
		expect(approved.message).toBe("do not lose me");
		expect(await PendingReplyModel.countDocuments({ postId })).toBe(0);
	});

	test("two approvals at once make one comment (#4314)", async () => {
		const author = await viewer("twice-op");
		const writer = await viewer("twice-writer");
		const { postId } = await createPost(author, "reviewed", undefined, {
			approveReplies: true,
		});
		const { comment } = await addComment(writer, postId, "only once");
		const results = await Promise.allSettled([
			approveReply(author, comment.id),
			approveReply(author, comment.id),
		]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await ReplyModel.countDocuments({ postId })).toBe(1);
		expect((await PostModel.findById(postId).lean())?.commentCount).toBe(1);
	});

	test("an approved reply lands under the reply it answers, at its depth (#1416)", async () => {
		const author = await viewer("deep-op");
		const writer = await viewer("deep-writer");
		const { postId } = await createPost(author, "reviewed", undefined, {
			approveReplies: true,
		});
		const { comment: top } = await addComment(author, postId, "top");
		const { comment: mid } = await addComment(author, postId, "mid", top.id);
		const held = await addComment(writer, postId, "deep", mid.id);
		expect(held.comment.inReplyTo).toBe(mid.id);
		await NotificationModel.deleteMany({});
		const approved = await approveReply(author, held.comment.id);
		expect(approved.inReplyTo).toBe(mid.id);
		expect(approved.replyTo).toBe(top.id);
		expect((await ReplyModel.findById(mid.id).lean())?.commentCount).toBe(1);
		// The author just read it: only its writer hears of the approval.
		const told = await NotificationModel.find({}).lean();
		expect(told.map((n) => [String(n.recipientId), n.title])).toEqual([
			[writer.id, "Reply approved"],
		]);
		// It quotes the reply and links to it: it goes when the reply does.
		await deleteComment(writer, approved.id);
		expect(await NotificationModel.countDocuments()).toBe(0);
	});

	test("a writer who blocked the author is not told of the approval (#6667)", async () => {
		const author = await viewer("blocked-op");
		const writer = await viewer("blocking-writer");
		const { postId } = await createPost(author, "reviewed", undefined, {
			approveReplies: true,
		});
		const { comment } = await addComment(writer, postId, "before the block");
		await setBlock(writer.userId, author.steamId, true);
		await NotificationModel.deleteMany({});
		const approved = await approveReply(author, comment.id);
		expect(approved.message).toBe("before the block");
		expect(await ReplyModel.countDocuments({ postId })).toBe(1);
		expect(await NotificationModel.countDocuments()).toBe(0);
	});

	test("the author's own replies skip the queue; declined and withdrawn ones are gone", async () => {
		const author = await viewer("drop-op");
		const writer = await viewer("drop-writer");
		const { postId } = await createPost(author, "reviewed", undefined, {
			approveReplies: true,
		});
		const own = await addComment(author, postId, "mine");
		expect(own.comment.awaitingApproval).toBeUndefined();
		const first = await addComment(writer, postId, "first");
		const second = await addComment(writer, postId, "second");
		const asked = () =>
			NotificationModel.countDocuments({ title: "Reply to approve" });
		expect(await asked()).toBe(2);
		await dropReply(author, first.comment.id);
		expect(await asked()).toBe(1);
		await dropReply(writer, second.comment.id);
		expect(await asked()).toBe(0);
		expect(await PendingReplyModel.countDocuments()).toBe(0);
		expect((await listComments(postId, null)).map((c) => c.message)).toEqual([
			"mine",
		]);
	});
});

describe("changing a post's options later", () => {
	test("the author changes them; back to the defaults leaves them out", async () => {
		const author = await viewer("opt-op");
		const stranger = await viewer("opt-stranger");
		const { postId } = await createPost(author, "change me");
		await setPostOptions(author, postId, {
			approveReplies: true,
			replyAudience: "followers",
		});
		let row = await PostModel.findById(postId).lean();
		expect(row?.replyAudience).toBe("followers");
		expect(row?.approveReplies).toBe(true);
		await expect(addComment(stranger, postId, "no")).rejects.toMatchObject({
			status: 403,
		});
		await setPostOptions(author, postId, {
			approveReplies: false,
			replyAudience: "anyone",
		});
		row = await PostModel.findById(postId).lean();
		expect(row?.replyAudience).toBeUndefined();
		expect(row?.approveReplies).toBeUndefined();
		await addComment(stranger, postId, "now I can");
	});

	test("only the author, and the guild audience only on a guild page post", async () => {
		const author = await viewer("opt2-op");
		const stranger = await viewer("opt2-stranger");
		const { postId } = await createPost(author, "mine");
		await expect(
			setPostOptions(stranger, postId, { replyAudience: "mentioned" })
		).rejects.toMatchObject({ status: 403 });
		await expect(
			setPostOptions(author, postId, { guildOnly: true })
		).rejects.toMatchObject({ code: "NOT_GUILD_POST", status: 400 });
	});
});
