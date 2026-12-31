// Comment edits follow the reply rules: the post author's approval, and blocks.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import { BlockModel, mongoose, ReplyModel, RevisionModel } from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { addComment, deleteComment } from "./comments";
import { approveReply } from "./pending-replies";
import { editComment, editPost } from "./post-edit";
import { createPost, setPostOptions } from "./posts";
import { addWallComment } from "./wall";

const itemShare = await import("./item-share");

setupTestDb("comment-edit-rules");
beforeEach(clearTestDatabase);

const viewer = async (name: string) => ({
	...(await player()),
	name,
	role: "user",
});

const block = (blocker: { id: string }, blocked: { id: string }) =>
	BlockModel.create({
		blockedId: new mongoose.Types.ObjectId(blocked.id),
		blockerId: new mongoose.Types.ObjectId(blocker.id),
	});

const textOf = async (id: string) => (await ReplyModel.findById(id))?.message;

const NEEDS_APPROVAL = { code: "EDIT_NEEDS_APPROVAL", status: 403 };
const BLOCKED = { code: "BLOCKED", status: 403 };

describe("a post whose author approves replies", () => {
	test("an approved reply keeps the words that were approved", async () => {
		const author = await viewer("ap-op");
		const fan = await viewer("ap-fan");
		const { postId } = await createPost(author, "ask me", undefined, {
			approveReplies: true,
		});
		const held = await addComment(fan, postId, "a question");
		const { id } = await approveReply(author, held.comment.id);
		await expect(editComment(fan, id, "other words")).rejects.toMatchObject(
			NEEDS_APPROVAL
		);
		expect(await textOf(id)).toBe("a question");
		expect(await RevisionModel.countDocuments({})).toBe(0);
		// The same words are no edit, and taking it back stays possible.
		expect((await editComment(fan, id, "a question")).id).toBe(id);
		await deleteComment(fan, id);
	});

	test("the author edits their own comments there", async () => {
		const author = await viewer("own-op");
		const { postId } = await createPost(author, "ask me", undefined, {
			approveReplies: true,
		});
		const { comment } = await addComment(author, postId, "rules");
		expect((await editComment(author, comment.id, "new rules")).message).toBe(
			"new rules"
		);
	});

	test("approval turned on during the edit still counts", async () => {
		const author = await viewer("mid-op");
		const fan = await viewer("mid-fan");
		const { postId } = await createPost(author, "open");
		const { comment } = await addComment(fan, postId, "hi");
		// Runs between the first look at the post and the write.
		const between = spyOn(itemShare, "assertItemsShareable").mockImplementation(
			async () => {
				await setPostOptions(author, postId, { approveReplies: true });
			}
		);
		try {
			await expect(
				editComment(fan, comment.id, "other words")
			).rejects.toMatchObject(NEEDS_APPROVAL);
		} finally {
			between.mockRestore();
		}
		expect(await textOf(comment.id)).toBe("hi");
		expect(await RevisionModel.countDocuments({})).toBe(0);
	});
});

describe("a block, either way", () => {
	test("between the writer and the post's author", async () => {
		const author = await viewer("bl-op");
		const fan = await viewer("bl-fan");
		const { postId } = await createPost(author, "open");
		const { comment } = await addComment(fan, postId, "hi");
		expect((await editComment(fan, comment.id, "hello")).message).toBe("hello");
		await block(author, fan);
		await expect(
			editComment(fan, comment.id, "other words")
		).rejects.toMatchObject(BLOCKED);
		await deleteComment(fan, comment.id);
	});

	test("between the writer and the player they answered", async () => {
		const author = await viewer("an-op");
		const [ann, bob] = [await viewer("an-ann"), await viewer("an-bob")];
		const { postId } = await createPost(author, "open");
		const { comment: first } = await addComment(ann, postId, "hi");
		const { comment } = await addComment(bob, postId, "hi ann", first.id);
		await block(bob, ann);
		await expect(
			editComment(bob, comment.id, "other words")
		).rejects.toMatchObject(BLOCKED);
	});

	test("between the writer and the owner of the guestbook", async () => {
		const owner = await viewer("gb-owner");
		const [writer, fan] = [await viewer("gb-writer"), await viewer("gb-fan")];
		const { post } = await addWallComment(writer, owner.steamId, "+rep");
		const { comment } = await addComment(fan, post.id, "same");
		await block(owner, fan);
		await expect(
			editComment(fan, comment.id, "other words")
		).rejects.toMatchObject(BLOCKED);
		await block(owner, writer);
		await expect(
			editPost(writer, post.id, "other words")
		).rejects.toMatchObject(BLOCKED);
	});
});
