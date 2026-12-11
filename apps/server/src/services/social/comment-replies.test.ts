// Replies to comments: each one sits under a top-level comment of the same
// post, one level deep (a reply to a reply goes under the same comment).
import { beforeEach, describe, expect, test } from "bun:test";
import { mongoose, PostModel } from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { addComment, listComments } from "./comments";
import { createPost } from "./posts";

setupTestDb("comment-replies");
beforeEach(clearTestDatabase);

const viewer = async (name: string) => ({
	...(await player()),
	name,
	role: "user",
});

describe("comment replies", () => {
	test("a reply goes under its top-level comment, one level deep", async () => {
		const author = await viewer("thread-op");
		const fan = await viewer("thread-fan");
		const { postId } = await createPost(author, "threads");
		const { comment: top } = await addComment(fan, postId, "top");
		expect(top.replyTo).toBeNull();
		const { comment: reply } = await addComment(author, postId, "re", top.id);
		expect(reply.replyTo).toBe(top.id);
		const { comment: deeper } = await addComment(
			fan,
			postId,
			"re re",
			reply.id
		);
		expect(deeper.replyTo).toBe(top.id);
		expect((await PostModel.findById(postId).lean())?.commentCount).toBe(3);
		const listed = await listComments(postId, null);
		expect(listed.map((c) => c.replyTo)).toEqual([null, top.id, top.id]);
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
});
