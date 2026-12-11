// The post author's marks on comments: an "Author" badge on the comments the
// post's author wrote, and "liked by the author" on the comments they liked.
import { beforeEach, describe, expect, test } from "bun:test";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { addComment, listComments, setCommentLike } from "./comments";
import { createPost } from "./posts";

setupTestDb("comment-author-marks");
beforeEach(clearTestDatabase);

const viewer = async (name: string) => ({
	...(await player()),
	name,
	role: "user",
});

describe("post author marks on comments", () => {
	test("the author's own comments and the comments the author liked", async () => {
		const author = await viewer("mark-op");
		const fan = await viewer("mark-fan");
		const other = await viewer("mark-other");
		const { postId } = await createPost(author, "marks");
		const fromFan = await addComment(fan, postId, "first");
		const fromAuthor = await addComment(author, postId, "thanks");
		const fromOther = await addComment(other, postId, "second");
		expect(fromFan.comment.byPostAuthor).toBe(false);
		expect(fromAuthor.comment.byPostAuthor).toBe(true);

		await setCommentLike(author, fromFan.comment.id, true);
		// Not the author's like, and the author's like of their own comment:
		// neither is an "author liked" mark.
		await setCommentLike(fan, fromOther.comment.id, true);
		await setCommentLike(author, fromAuthor.comment.id, true);
		// The same for every viewer, signed in or not.
		for (const who of [null, other]) {
			// biome-ignore lint/performance/noAwaitInLoops: two small reads
			const marks = (await listComments(postId, who)).map((c) => [
				c.byPostAuthor,
				c.likedByPostAuthor,
			]);
			expect(marks).toEqual([
				[false, true],
				[true, false],
				[false, false],
			]);
		}

		await setCommentLike(author, fromFan.comment.id, false);
		const [first] = await listComments(postId, null);
		expect(first?.likedByPostAuthor).toBe(false);
	});
});
