// An author's own comment by its id over HTTP (/api/tf2/trading/comments):
// rewriting it (PATCH /comments/:id) and deleting it (DELETE /comments/:id),
// under listings and classifieds alike. Only the author may, never the post's
// owner; the author is the session user. Reporting a comment is in
// comments-report.routes.test.ts.
import { describe, expect, test } from "bun:test";
import type {
	CommentDeleted,
	TradeComment,
} from "@hype/contracts/tf2-trading/comments";
import {
	commentDeletedSchema,
	MAX_COMMENT_LENGTH,
	tradeCommentSchema,
} from "@hype/contracts/tf2-trading/comments";
import type { SessionUser } from "./testing/kit";
import {
	call,
	exhaustLimit,
	expectError,
	expectShape,
	makeUser,
	ok,
	registerOutpostSuite,
	setHidden,
} from "./testing/kit";
import { UNKNOWN_ID } from "./testing/moderation";
import {
	BAD_ID,
	commentPath,
	KINDS,
	onPost,
	postWithComment,
	readPost,
	threadPage,
} from "./testing/posts";

registerOutpostSuite();

const edit = (
	user: SessionUser | null,
	comment: { id: string },
	body: unknown = { body: "Would you take 3 keys?" }
) => call("PATCH", commentPath(comment), user, { body });

const remove = (user: SessionUser | null, comment: { id: string }) =>
	call("DELETE", commentPath(comment), user);

/** Both routes, each sent with a valid body where it takes one. */
const ROUTES = [
	["PATCH", edit],
	["DELETE", remove],
] as const;

describe("who may change a comment", () => {
	test.each(ROUTES)(
		"%s answers 401 signed out and 403 to anyone but the author, the post's owner included",
		async (_method, send) => {
			const owner = await makeUser();
			const author = await makeUser();
			const other = await makeUser();
			const { comment, post } = await postWithComment(
				"listings",
				owner,
				author
			);
			await expectError(await send(null, comment), 401, "UNAUTHORIZED");
			for (const user of [owner, other]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(await send(user, comment), 403, "FORBIDDEN");
			}
			expect((await threadPage("listings", post)).items).toEqual([comment]);
		}
	);

	test.each(ROUTES)(
		"%s answers 400 for a bad id and 404 for an unknown or deleted comment",
		async (_method, send) => {
			const owner = await makeUser();
			const author = await makeUser();
			const { comment } = await postWithComment("classifieds", owner, author);
			await ok(await remove(author, comment));
			await expectError(
				await send(author, { id: BAD_ID }),
				400,
				"VALIDATION_ERROR"
			);
			for (const target of [{ id: UNKNOWN_ID }, comment]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(await send(author, target), 404, "NOT_FOUND");
			}
		}
	);

	test.each(ROUTES)(
		"%s answers 404 under a post a moderator hid from the author",
		async (_method, send) => {
			const owner = await makeUser();
			const author = await makeUser();
			const moderator = await makeUser("mod");
			const { comment, post } = await postWithComment(
				"listings",
				owner,
				author
			);
			await setHidden(moderator, "posts", post.id);
			await expectError(await send(author, comment), 404, "NOT_FOUND");
		}
	);

	test.each(ROUTES)(
		"%s answers 429 past the author's write limit",
		async (_method, send) => {
			const owner = await makeUser();
			const author = await makeUser();
			const { comment } = await postWithComment("listings", owner, author);
			await exhaustLimit("write", author);
			await expectError(await send(author, comment), 429, "RATE_LIMITED");
		}
	);
});

describe("PATCH /comments/:id", () => {
	test.each(KINDS)(
		"200 under /%s: the rewritten comment, marked edited, exact shape",
		async (kind) => {
			const owner = await makeUser();
			const author = await makeUser();
			const { comment, post } = await postWithComment(kind, owner, author);
			const res = await edit(author, comment, {
				body: "  Would you take 3 keys & a < 1 ref?  ",
			});
			const edited = expectShape(
				tradeCommentSchema,
				await ok<TradeComment>(res)
			);
			expect(edited).toEqual({
				...comment,
				body: "Would you take 3 keys & a < 1 ref?",
				editedAt: expect.any(String),
			});
			expect((await threadPage(kind, post)).items).toEqual([edited]);
			expect((await readPost(kind, post)).commentCount).toBe(1);
		}
	);

	test.each(KINDS)(
		"400 under /%s for a body outside the contract, HTML or money",
		async (kind) => {
			const owner = await makeUser();
			const author = await makeUser();
			const { comment, post } = await postWithComment(kind, owner, author);
			for (const body of [
				{},
				{ body: "" },
				{ body: "   " },
				{ body: "x".repeat(MAX_COMMENT_LENGTH + 1) },
				{ body: "3 keys?", authorId: owner.id },
				{ body: "Nice <i>hat</i>" },
				{ body: "</textarea><script>alert(1)</script>" },
				{ body: "Bell \u0007 here" },
				{ body: "Or 15 usd via PayPal" },
			]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(
					await edit(author, comment, body),
					400,
					"VALIDATION_ERROR"
				);
			}
			expect((await threadPage(kind, post)).items).toEqual([comment]);
		}
	);

	test.each(KINDS)(
		"409 under /%s for a comment a moderator hid and under a closed post",
		async (kind) => {
			const owner = await makeUser();
			const author = await makeUser();
			const moderator = await makeUser("mod");
			const hidden = await postWithComment(kind, owner, author);
			await setHidden(moderator, "comments", hidden.comment.id);
			await expectError(
				await edit(author, hidden.comment),
				409,
				"COMMENT_LOCKED"
			);

			const closed = await postWithComment(kind, owner, author);
			await ok(await onPost("POST", kind, closed.post, owner, "/close"));
			await expectError(await edit(author, closed.comment), 409, "POST_CLOSED");
			expect((await threadPage(kind, closed.post)).items).toEqual([
				closed.comment,
			]);
		}
	);
});

describe("DELETE /comments/:id", () => {
	test.each(KINDS)(
		"200 under /%s: gone from the thread and the count, exact shape; once only",
		async (kind) => {
			const owner = await makeUser();
			const author = await makeUser();
			const { comment, post } = await postWithComment(kind, owner, author);
			const res = await remove(author, comment);
			const deleted = expectShape(
				commentDeletedSchema,
				await ok<CommentDeleted>(res)
			);
			expect(deleted).toEqual({ deleted: true, id: comment.id });
			expect((await threadPage(kind, post)).items).toEqual([]);
			expect(await readPost(kind, post)).toEqual(post);
			await expectError(await remove(author, comment), 404, "NOT_FOUND");
		}
	);

	test.each(KINDS)(
		"200 under /%s for the author's comment a moderator hid, and under a closed post",
		async (kind) => {
			const owner = await makeUser();
			const author = await makeUser();
			const moderator = await makeUser("mod");
			const { comment, post } = await postWithComment(kind, owner, author);
			const kept = await postWithComment(kind, owner, author);
			await setHidden(moderator, "comments", comment.id);
			expect((await readPost(kind, post)).commentCount).toBe(0);

			expect(await ok(await remove(author, comment))).toEqual({
				deleted: true,
				id: comment.id,
			});
			expect((await threadPage(kind, post, moderator)).items).toEqual([]);
			// The hide took it out of the count already; deleting does not again.
			expect((await readPost(kind, post)).commentCount).toBe(0);

			await ok(await onPost("POST", kind, kept.post, owner, "/close"));
			expect(await ok(await remove(author, kept.comment))).toEqual({
				deleted: true,
				id: kept.comment.id,
			});
		}
	);
});
