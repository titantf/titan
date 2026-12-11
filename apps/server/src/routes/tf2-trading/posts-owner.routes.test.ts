// An owner's own actions on a post over HTTP, for listings and classifieds
// alike: closing it (POST /:kind/:id/close), bumping it back to the top
// (POST /:kind/:id/bump, once per 30 minutes, free) and deleting it with its
// thread (DELETE /:kind/:id). Only the owner may; the owner is the session
// user. Reporting is in posts-report, comments in posts-comments.
import { describe, expect, test } from "bun:test";
import type {
	BumpResult,
	PostDeleted,
} from "@hype/contracts/tf2-trading/posts";
import {
	BUMP_COOLDOWN_MS,
	bumpResultSchema,
	postDeletedSchema,
} from "@hype/contracts/tf2-trading/posts";

import {
	board,
	call,
	db,
	exhaustLimit,
	expectError,
	expectShape,
	fileReport,
	makeUser,
	ok,
	postComment,
	postPath,
	registerOutpostSuite,
	setHidden,
} from "./testing/kit";
import { UNKNOWN_ID } from "./testing/moderation";
import type { AnyPost } from "./testing/posts";
import {
	BAD_ID,
	expectPost,
	KINDS,
	newItemPost,
	newPost,
	onPost,
	readPost,
} from "./testing/posts";

registerOutpostSuite();

/** The owner's actions: method and the suffix after the post's path. */
const ACTIONS = [
	["POST", "/close"],
	["POST", "/bump"],
	["DELETE", ""],
] as const;

const CASES = KINDS.flatMap((kind) =>
	ACTIONS.map(([method, suffix]) => [kind, method, suffix] as const)
);

describe("who may act on a post", () => {
	test.each(CASES)(
		"/%s: %s %s answers 401 signed out and 403 to another user, leaving the post as it was",
		async (kind, method, suffix) => {
			const owner = await makeUser();
			const other = await makeUser();
			const post = await newPost(kind, owner);
			board.advance(BUMP_COOLDOWN_MS);
			await expectError(
				await onPost(method, kind, post, null, suffix),
				401,
				"UNAUTHORIZED"
			);
			await expectError(
				await onPost(method, kind, post, other, suffix),
				403,
				"FORBIDDEN"
			);
			expect(await readPost(kind, post)).toEqual(post);
		}
	);

	test.each(CASES)(
		"/%s: %s %s answers 400 for a bad id and 404 for an unknown or hidden-from-the-caller id",
		async (kind, method, suffix) => {
			const owner = await makeUser();
			const moderator = await makeUser("mod");
			const other = await makeUser();
			const hidden = await newPost(kind, owner);
			await setHidden(moderator, "posts", hidden.id);
			await expectError(
				await onPost(method, kind, { id: BAD_ID }, owner, suffix),
				400,
				"VALIDATION_ERROR"
			);
			await expectError(
				await onPost(method, kind, { id: UNKNOWN_ID }, owner, suffix),
				404,
				"NOT_FOUND"
			);
			await expectError(
				await onPost(method, kind, hidden, other, suffix),
				404,
				"NOT_FOUND"
			);
		}
	);

	test.each(CASES)(
		"/%s: %s %s answers 429 past the caller's write limit",
		async (kind, method, suffix) => {
			const owner = await makeUser();
			const post = await newPost(kind, owner);
			board.advance(BUMP_COOLDOWN_MS);
			await exhaustLimit("write", owner);
			await expectError(
				await onPost(method, kind, post, owner, suffix),
				429,
				"RATE_LIMITED"
			);
		}
	);
});

describe("POST /:kind/:id/close", () => {
	test.each(KINDS)(
		"200 on /%s: the post, closed, exact shape; it leaves the live list",
		async (kind) => {
			const owner = await makeUser();
			const post = await newPost(kind, owner);
			const res = await onPost("POST", kind, post, owner, "/close");
			const closed = expectPost(kind, await ok<AnyPost>(res));
			expect(closed).toEqual({
				...post,
				closedAt: expect.any(String),
				status: "closed",
			});
			expect(await readPost(kind, post)).toEqual(closed);
			const live = await ok<{ items: AnyPost[] }>(
				await call("GET", `/${kind}?ownerId=${owner.id}`)
			);
			expect(live.items).toEqual([]);
		}
	);

	test.each(KINDS)(
		"409 POST_CLOSED on /%s when closed already",
		async (kind) => {
			const owner = await makeUser();
			const post = await newPost(kind, owner);
			await ok(await onPost("POST", kind, post, owner, "/close"));
			await expectError(
				await onPost("POST", kind, post, owner, "/close"),
				409,
				"POST_CLOSED"
			);
		}
	);
});

describe("POST /:kind/:id/bump", () => {
	test.each(KINDS)(
		"200 on /%s after the cooldown: the new bump time and the next one, exact shape",
		async (kind) => {
			const owner = await makeUser();
			const post = await newItemPost(kind, owner);
			board.advance(BUMP_COOLDOWN_MS);
			const res = await onPost("POST", kind, post, owner, "/bump");
			const result = expectShape(bumpResultSchema, await ok<BumpResult>(res));
			expect(Date.parse(result.nextBumpAt) - Date.parse(result.bumpedAt)).toBe(
				BUMP_COOLDOWN_MS
			);
			expect(Date.parse(result.bumpedAt)).toBeGreaterThanOrEqual(
				Date.parse(post.bumpedAt) + BUMP_COOLDOWN_MS
			);
			expect(await readPost(kind, post)).toEqual({
				...post,
				bumpedAt: result.bumpedAt,
				status: "bumped",
			});
			const again = await expectError(
				await onPost("POST", kind, post, owner, "/bump"),
				429,
				"BUMP_COOLDOWN"
			);
			expect(again.details?.retryAt).toBe(result.nextBumpAt);
		}
	);

	test.each(KINDS)(
		"429 BUMP_COOLDOWN on /%s within 30 minutes of posting, with the time it opens",
		async (kind) => {
			const owner = await makeUser();
			const post = await newPost(kind, owner);
			const refused = await expectError(
				await onPost("POST", kind, post, owner, "/bump"),
				429,
				"BUMP_COOLDOWN"
			);
			expect(refused.details?.retryAt).toBe(
				new Date(Date.parse(post.bumpedAt) + BUMP_COOLDOWN_MS).toISOString()
			);
			expect(await readPost(kind, post)).toEqual(post);
		}
	);

	test.each(KINDS)(
		"409 ITEM_UNAVAILABLE on /%s when the item left the owner's backpack",
		async (kind) => {
			const owner = await makeUser();
			const post = await newItemPost(kind, owner);
			board.setBackpack(owner.steamId, []);
			board.advance(BUMP_COOLDOWN_MS);
			await expectError(
				await onPost("POST", kind, post, owner, "/bump"),
				409,
				"ITEM_UNAVAILABLE"
			);
			expect(await readPost(kind, post)).toEqual(post);
		}
	);

	test.each(KINDS)(
		"409 on /%s for a closed post and for one a moderator hid",
		async (kind) => {
			const owner = await makeUser();
			const moderator = await makeUser("mod");
			const closed = await newPost(kind, owner);
			await ok(await onPost("POST", kind, closed, owner, "/close"));
			const hidden = await newPost(kind, owner);
			await setHidden(moderator, "posts", hidden.id);
			board.advance(BUMP_COOLDOWN_MS);
			await expectError(
				await onPost("POST", kind, closed, owner, "/bump"),
				409,
				"POST_CLOSED"
			);
			await expectError(
				await onPost("POST", kind, hidden, owner, "/bump"),
				409,
				"POST_HIDDEN"
			);
		}
	);
});

describe("DELETE /:kind/:id", () => {
	test.each(KINDS)(
		"200 on /%s: gone with its comments and bookmarks, exact shape",
		async (kind) => {
			const owner = await makeUser();
			const reader = await makeUser();
			const post = await newPost(kind, owner);
			await postComment(reader, post, undefined, kind);
			await ok(
				await onPost("PUT", kind, post, reader, "/bookmark", {
					body: { bookmarked: true },
				})
			);

			const res = await onPost("DELETE", kind, post, owner);
			const deleted = expectShape(
				postDeletedSchema,
				await ok<PostDeleted>(res)
			);
			expect(deleted).toEqual({ deleted: true, id: post.id });
			await expectError(
				await onPost("GET", kind, post, owner),
				404,
				"NOT_FOUND"
			);
			await expectError(
				await onPost("GET", kind, post, null, "/comments"),
				404,
				"NOT_FOUND"
			);
			const left = await Promise.all([
				db.Tf2TradeCommentModel.countDocuments({ postId: post.id }),
				db.Tf2TradeBookmarkModel.countDocuments({ postId: post.id }),
			]);
			expect(left).toEqual([0, 0]);
			await expectError(
				await onPost("DELETE", kind, post, owner),
				404,
				"NOT_FOUND"
			);
		}
	);

	test.each(KINDS)("200 on /%s for a closed post too", async (kind) => {
		const owner = await makeUser();
		const post = await newPost(kind, owner);
		await ok(await onPost("POST", kind, post, owner, "/close"));
		expect(await ok(await onPost("DELETE", kind, post, owner))).toEqual({
			deleted: true,
			id: post.id,
		});
	});

	test.each(KINDS)(
		"409 UNDER_REVIEW on /%s while a report on it or its thread is open",
		async (kind) => {
			const owner = await makeUser();
			const reporter = await makeUser();
			const reported = await newPost(kind, owner);
			await fileReport(reporter, postPath(reported, kind));
			const withThread = await newPost(kind, owner);
			const comment = await postComment(owner, withThread, undefined, kind);
			await fileReport(reporter, `/comments/${comment.id}`);
			for (const post of [reported, withThread]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(
					await onPost("DELETE", kind, post, owner),
					409,
					"UNDER_REVIEW"
				);
				expect((await readPost(kind, post)).id).toBe(post.id);
			}
		}
	);

	test.each(KINDS)(
		"409 POST_HIDDEN on /%s for a post a moderator hid",
		async (kind) => {
			const owner = await makeUser();
			const moderator = await makeUser("mod");
			const post = await newPost(kind, owner);
			await setHidden(moderator, "posts", post.id);
			await expectError(
				await onPost("DELETE", kind, post, owner),
				409,
				"POST_HIDDEN"
			);
			expect((await readPost(kind, post, owner)).hidden).toBe(true);
		}
	);
});
