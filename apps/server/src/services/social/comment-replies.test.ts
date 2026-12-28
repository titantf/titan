// Replies (#1416): a comment or a reply can be answered at any depth, and each
// opens on its own with what it answers above and its replies below.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	BlockModel,
	mongoose,
	NotificationModel,
	PostModel,
	ReplyModel,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import {
	listComments,
	listCommentsPage,
	readReplyThread,
} from "./comment-list";
import { addComment, deleteComment, setCommentLike } from "./comments";
import { setPostLike, setPostSubscription } from "./post-reactions";
import { createPost } from "./posts";
import { deletePost } from "./removal";

setupTestDb("comment-replies");
beforeEach(clearTestDatabase);

const viewer = async (name: string) => ({
	...(await player()),
	name,
	role: "user",
});
type Player = Awaited<ReturnType<typeof viewer>>;

const answersOf = async (id: string) =>
	(await ReplyModel.findById(id).lean())?.commentCount;

/** A conversation `depth` replies deep, the two players taking turns. */
async function chain(postId: string, players: Player[], depth: number) {
	const ids: string[] = [];
	for (let i = 0; i < depth; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each reply answers the one before
		const { comment } = await addComment(
			players[i % players.length] as Player,
			postId,
			`level ${i + 1}`,
			ids.at(-1)
		);
		ids.push(comment.id);
	}
	return ids;
}

describe("comment replies", () => {
	test("a reply keeps what it answers and the top-level comment above it", async () => {
		const author = await viewer("thread-op");
		const fan = await viewer("thread-fan");
		const { postId } = await createPost(author, "threads");
		const { comment: top } = await addComment(fan, postId, "top");
		expect([top.replyTo, top.inReplyTo]).toEqual([null, null]);
		const { comment: reply } = await addComment(author, postId, "re", top.id);
		expect([reply.replyTo, reply.inReplyTo]).toEqual([top.id, top.id]);
		const { comment: deeper } = await addComment(
			fan,
			postId,
			"re re",
			reply.id
		);
		expect([deeper.replyTo, deeper.inReplyTo]).toEqual([top.id, reply.id]);
		expect((await PostModel.findById(postId).lean())?.commentCount).toBe(3);
		const listed = await listComments(postId, null);
		expect(listed.map((c) => c.inReplyTo)).toEqual([null, top.id, reply.id]);
		expect(listed.map((c) => c.commentCount)).toEqual([1, 1, 0]);

		await deleteComment(fan, deeper.id);
		expect(await answersOf(reply.id)).toBe(0);
		expect(await answersOf(top.id)).toBe(1);
	});

	test("the comment replied to must be on the same post and exist", async () => {
		const author = await viewer("thread-op2");
		const fan = await viewer("thread-fan2");
		const { postId } = await createPost(author, "here");
		const { postId: elsewhere } = await createPost(author, "elsewhere");
		const { comment: top } = await addComment(fan, postId, "top");
		await expect(
			addComment(fan, elsewhere, "wrong post", top.id)
		).rejects.toMatchObject({ status: 404 });
		await expect(
			addComment(
				fan,
				postId,
				"no such comment",
				String(new mongoose.Types.ObjectId())
			)
		).rejects.toMatchObject({ status: 404 });
		expect((await PostModel.findById(elsewhere).lean())?.commentCount).toBe(0);
	});

	test("replies are never read as feed posts", async () => {
		const author = await viewer("feed-op");
		const { postId } = await createPost(author, "a post");
		const { comment } = await addComment(author, postId, "a reply");
		expect(await PostModel.findById(comment.id).lean()).toBeNull();
		expect(await PostModel.countDocuments({})).toBe(1);
		expect(await ReplyModel.findById(postId).lean()).toBeNull();
		expect(await ReplyModel.countDocuments({})).toBe(1);
	});
});

describe("a comment on its own page", () => {
	test("six deep: what it answers above, its replies below", async () => {
		const author = await viewer("deep-op");
		const fan = await viewer("deep-fan");
		const { postId } = await createPost(author, "deep");
		const ids = await chain(postId, [fan, author], 6);
		const { comment: aside } = await addComment(fan, postId, "aside", ids[0]);
		await setCommentLike(author, ids[2] as string, true);

		const page = await readReplyThread(ids[2] as string, author);
		expect(page.post.id).toBe(postId);
		expect(page.ancestors.map((a) => a.id)).toEqual(ids.slice(0, 2));
		expect(page.ancestors.map((a) => a.comment?.message)).toEqual([
			"level 1",
			"level 2",
		]);
		expect(page.comment).toMatchObject({
			commentCount: 1,
			id: ids[2],
			likeCount: 1,
			liked: true,
		});
		expect(page.replies.map((r) => r.id)).toEqual(ids.slice(3));
		expect(page.rules.canReply).toBe(true);

		const last = await readReplyThread(ids[5] as string, null);
		expect(last.ancestors.map((a) => a.id)).toEqual(ids.slice(0, 5));
		expect(last.replies).toEqual([]);
		const first = await readReplyThread(ids[0] as string, null);
		expect(first.replies.map((r) => r.id)).toEqual([...ids.slice(1), aside.id]);
	});

	test("a removed or blocked one above leaves a gap; the rest stays", async () => {
		const author = await viewer("gap-op");
		const fan = await viewer("gap-fan");
		const { postId } = await createPost(author, "gap");
		const ids = await chain(postId, [fan, author], 4);
		await deleteComment(author, ids[1] as string);
		const page = await readReplyThread(ids[3] as string, null);
		expect(page.ancestors.map((a) => a.comment?.id)).toEqual([
			ids[0],
			undefined,
			ids[2],
		]);
		expect(page.ancestors[1]?.id).toBe(ids[1] as string);
		// The replies below a removed one still count as part of the conversation.
		const top = await readReplyThread(ids[0] as string, null);
		expect(top.replies.map((r) => r.id)).toEqual(ids.slice(2));
		await expect(readReplyThread(ids[1] as string, null)).rejects.toMatchObject(
			{ status: 404 }
		);

		await BlockModel.create({
			blockedId: new mongoose.Types.ObjectId(fan.id),
			blockerId: new mongoose.Types.ObjectId(author.id),
		});
		const blocked = await readReplyThread(ids[3] as string, author);
		expect(blocked.ancestors.map((a) => a.comment?.id)).toEqual([
			undefined,
			undefined,
			undefined,
		]);
		await expect(
			readReplyThread(ids[0] as string, author)
		).rejects.toMatchObject({ status: 404 });
	});
});

describe("a conversation longer than one answer (#4471)", () => {
	test("the newest come first, the older ones page by page", async () => {
		const author = await viewer("long-op");
		const { postId } = await createPost(author, "long");
		const { comment: top } = await addComment(author, postId, "top");
		const from = Date.parse(top.createdAt) + 1000;
		await ReplyModel.insertMany(
			Array.from({ length: 504 }, (_, i) => ({
				authorId: new mongoose.Types.ObjectId(author.id),
				createdAt: new Date(from + i),
				inReplyToId: new mongoose.Types.ObjectId(top.id),
				message: `reply ${i}`,
				postId: new mongoose.Types.ObjectId(postId),
				replyToId: new mongoose.Types.ObjectId(top.id),
			}))
		);
		const said = (rows: { message: string }[]) => rows.map((c) => c.message);
		const replies = Array.from({ length: 504 }, (_, i) => `reply ${i}`);

		// The comment they answer is older, and still stands above them.
		const newest = await listCommentsPage(postId, author);
		expect(said(newest.items)).toEqual(["top", ...replies.slice(4)]);
		const older = await listCommentsPage(
			postId,
			author,
			newest.nextCursor ?? ""
		);
		expect(said(older.items)).toEqual(["top", ...replies.slice(0, 4)]);
		expect(older.nextCursor).toBeNull();

		const page = await readReplyThread(top.id, author);
		expect(said(page.replies)).toEqual(replies.slice(4));
		const rest = await readReplyThread(top.id, author, page.nextCursor ?? "");
		expect(said(rest.replies)).toEqual(replies.slice(0, 4));
		expect(rest.nextCursor).toBeNull();

		await expect(
			readReplyThread(top.id, author, "nonsense")
		).rejects.toMatchObject({ code: "INVALID_CURSOR", status: 400 });
		await expect(
			listCommentsPage(postId, author, "nonsense")
		).rejects.toMatchObject({ code: "INVALID_CURSOR", status: 400 });
	});
});

describe("who hears about a reply", () => {
	test("the writer of the comment it answers, once, and the post's author", async () => {
		const author = await viewer("tell-op");
		const fan = await viewer("tell-fan");
		const other = await viewer("tell-other");
		const { postId } = await createPost(author, "tell");
		const { comment: top } = await addComment(fan, postId, "top");
		await NotificationModel.deleteMany({});
		await addComment(other, postId, "an answer", top.id);
		const titles = async (who: Player) =>
			(await NotificationModel.find({ recipientId: who.id }).lean()).map(
				(n) => n.title
			);
		expect(await titles(fan)).toEqual(["New Reply"]);
		expect(await titles(author)).toEqual(["New Comment"]);
		expect(await titles(other)).toEqual([]);
	});

	test("a deleted comment or post leaves nobody's inbox a dead link (#4427)", async () => {
		const author = await viewer("gone-op");
		const fan = await viewer("gone-fan");
		const { postId } = await createPost(author, "gone");
		const { postId: other } = await createPost(author, "stays");
		const { comment: top } = await addComment(fan, postId, "top");
		await addComment(fan, other, "elsewhere");
		await NotificationModel.deleteMany({ recipientId: author.id });
		const { comment: kept } = await addComment(author, postId, "one", top.id);
		const { comment } = await addComment(author, postId, "two", top.id);
		await setCommentLike(fan, comment.id, true);
		await setPostLike(fan, other, true);
		const left = async (who: Player) =>
			(
				await NotificationModel.find({
					"payload.postId": { $exists: true },
					recipientId: who.id,
				}).lean()
			).map((n) => n.payload.commentId ?? n.payload.targetId);
		expect((await left(fan)).toSorted()).toEqual(
			[comment.id, kept.id].toSorted()
		);
		await deleteComment(author, comment.id);
		expect(await left(fan)).toEqual([kept.id]);
		expect(await left(author)).toEqual([other]);
		await deletePost(author, postId);
		expect(await left(fan)).toEqual([]);
		expect(await left(author)).toEqual([other]);
	});

	test("nobody hears of a comment or a like by a player they blocked", async () => {
		const author = await viewer("quiet-op");
		const fan = await viewer("quiet-fan");
		const other = await viewer("quiet-other");
		const { postId } = await createPost(author, "quiet");
		await setPostSubscription(fan, postId, true);
		const { postId: own } = await createPost(fan, "mine");
		const { comment } = await addComment(fan, postId, "hello");
		await BlockModel.create({
			blockedId: new mongoose.Types.ObjectId(other.id),
			blockerId: new mongoose.Types.ObjectId(fan.id),
		});
		await NotificationModel.deleteMany({});
		await addComment(other, postId, "me too");
		await setCommentLike(other, comment.id, true);
		await setPostLike(other, own, true);
		await setCommentLike(author, comment.id, true);
		const told = await NotificationModel.find({}).lean();
		expect(
			told.map((n) => [String(n.recipientId), n.title]).toSorted()
		).toEqual(
			[
				[author.id, "New Comment"],
				[fan.id, "New Like"],
			].toSorted()
		);
	});
});
