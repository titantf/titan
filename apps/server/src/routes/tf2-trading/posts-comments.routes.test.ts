// The comment thread under a post over HTTP, for listings and classifieds
// alike: reading it (GET /:kind/:id/comments, public, oldest first) and adding
// to it (POST /:kind/:id/comments, plain text held to keys and metal). A
// comment by its own id (edit, delete, report) is in comments-*.routes.test.ts.
import { describe, expect, test } from "bun:test";
import type {
	CommentPage,
	TradeComment,
} from "@hype/contracts/tf2-trading/comments";
import {
	commentPageSchema,
	MAX_COMMENT_LENGTH,
	MAX_POST_COMMENTS,
	tradeCommentSchema,
} from "@hype/contracts/tf2-trading/comments";
import type { SessionUser } from "./testing/kit";
import {
	db,
	exhaustLimit,
	expectError,
	expectShape,
	makeUser,
	makeUserWithoutSteam,
	ok,
	postComment,
	registerOutpostSuite,
	setHidden,
} from "./testing/kit";
import { UNKNOWN_ID } from "./testing/moderation";
import type { KindPath } from "./testing/posts";
import {
	BAD_ID,
	freshAddress,
	KINDS,
	newPost,
	onPost,
	readPost,
	threadPage,
} from "./testing/posts";

registerOutpostSuite();

/**
 * The one user of this suite without a Steam account: profiles keep their
 * Steam id unique, so a second profile without one would collide.
 */
let steamless: Promise<SessionUser> | undefined;
const steamlessUser = (): Promise<SessionUser> => {
	steamless ??= makeUserWithoutSteam();
	return steamless;
};

const comment = (
	kind: KindPath,
	post: { id: string },
	user: SessionUser | null,
	body: unknown = { body: "Would you take 2 keys for it?" }
) => onPost("POST", kind, post, user, "/comments", { body });

describe("GET /:kind/:id/comments", () => {
	test.each(KINDS)(
		"200 on /%s: public, oldest first, the poster's answers marked, exact shape",
		async (kind) => {
			const owner = await makeUser();
			const trader = await makeUser();
			const post = await newPost(kind, owner);
			const asked = await postComment(trader, post, "2 keys?", kind);
			const answered = await postComment(owner, post, "Make it 3", kind);
			expect([asked.byOwner, answered.byOwner]).toEqual([false, true]);

			for (const reader of [null, trader, owner]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				const res = await onPost("GET", kind, post, reader, "/comments");
				const page = expectShape(commentPageSchema, await ok<CommentPage>(res));
				expect(page).toEqual({ items: [asked, answered], nextCursor: null });
			}
		}
	);

	test.each(KINDS)(
		"a hidden comment on /%s: left out for traders, shown with the reason to moderators",
		async (kind) => {
			const owner = await makeUser();
			const trader = await makeUser();
			const moderator = await makeUser("mod");
			const post = await newPost(kind, owner);
			const kept = await postComment(trader, post, "2 keys?", kind);
			const hidden = await postComment(trader, post, "Spam spam", kind);
			await setHidden(moderator, "comments", hidden.id);

			for (const reader of [null, trader, owner]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				expect((await threadPage(kind, post, reader)).items).toEqual([kept]);
			}
			expect((await threadPage(kind, post, moderator)).items).toEqual([
				kept,
				{ ...hidden, hidden: true, hiddenReason: "Spam" },
			]);
			expect((await readPost(kind, post)).commentCount).toBe(1);
		}
	);

	test.each(KINDS)(
		"pages on with the cursor on /%s without overlap",
		async (kind) => {
			const owner = await makeUser();
			const post = await newPost(kind, owner);
			const first = await postComment(owner, post, "First", kind);
			const second = await postComment(owner, post, "Second", kind);
			const one = await threadPage(kind, post, null, "?limit=1");
			expect(one.items).toEqual([first]);
			const cursor = encodeURIComponent(one.nextCursor ?? "");
			const two = await threadPage(
				kind,
				post,
				null,
				`?limit=1&cursor=${cursor}`
			);
			expect(two).toEqual({ items: [second], nextCursor: null });
		}
	);

	test.each(KINDS)(
		"400 on /%s for a query outside the contract and a bad id",
		async (kind) => {
			const owner = await makeUser();
			const post = await newPost(kind, owner);
			for (const query of ["limit=0", "limit=51", "cursor=", "sort=desc"]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(
					await onPost("GET", kind, post, null, `/comments?${query}`),
					400,
					"VALIDATION_ERROR"
				);
			}
			await expectError(
				await onPost("GET", kind, { id: BAD_ID }, null, "/comments"),
				400,
				"VALIDATION_ERROR"
			);
		}
	);

	test.each(KINDS)(
		"404 on /%s for an unknown post and for one hidden from the reader",
		async (kind) => {
			const owner = await makeUser();
			const trader = await makeUser();
			const moderator = await makeUser("mod");
			const hidden = await newPost(kind, owner);
			const said = await postComment(trader, hidden, "2 keys?", kind);
			await setHidden(moderator, "posts", hidden.id);
			for (const [post, reader] of [
				[{ id: UNKNOWN_ID }, owner],
				[hidden, null],
				[hidden, trader],
			] as const) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(
					await onPost("GET", kind, post, reader, "/comments"),
					404,
					"NOT_FOUND"
				);
			}
			expect((await threadPage(kind, hidden, owner)).items).toEqual([said]);
		}
	);

	test.each(KINDS)(
		"429 on /%s past the read limit, per account and signed out per address",
		async (kind) => {
			const owner = await makeUser();
			const reader = await makeUser();
			const post = await newPost(kind, owner);
			const said = await postComment(owner, post, "Still for sale", kind);
			const ip = freshAddress();
			await exhaustLimit("read", reader);
			await exhaustLimit("read", { ip });
			await expectError(
				await onPost("GET", kind, post, reader, "/comments"),
				429,
				"RATE_LIMITED"
			);
			await expectError(
				await onPost("GET", kind, post, null, "/comments", { ip }),
				429,
				"RATE_LIMITED"
			);
			// Other accounts and addresses keep their own windows.
			expect((await threadPage(kind, post, owner)).items).toEqual([said]);
			expect((await threadPage(kind, post)).items).toEqual([said]);
		}
	);
});

describe("POST /:kind/:id/comments", () => {
	test.each(KINDS)(
		"201 on /%s: the new comment as plain text, exact shape; the post counts it",
		async (kind) => {
			const owner = await makeUser();
			const trader = await makeUser();
			const post = await newPost(kind, owner);
			const text = "Under < 2 keys & no low balls?";
			const res = await comment(kind, post, trader, { body: `  ${text}  ` });
			const created = expectShape(
				tradeCommentSchema,
				await ok<TradeComment>(res, 201)
			);
			expect(created).toEqual({
				author: {
					id: trader.id,
					image: null,
					name: trader.name,
					steamId: trader.steamId,
				},
				// Trimmed, otherwise answered as written: screens print it as text.
				body: text,
				by: trader.name,
				byOwner: false,
				editedAt: null,
				hidden: false,
				hiddenReason: null,
				id: expect.any(String),
				postId: post.id,
				when: expect.any(String),
			});
			expect(await readPost(kind, post)).toEqual({ ...post, commentCount: 1 });
			expect((await threadPage(kind, post)).items).toEqual([created]);
		}
	);

	test.each(KINDS)("401 on /%s signed out", async (kind) => {
		const owner = await makeUser();
		const post = await newPost(kind, owner);
		await expectError(await comment(kind, post, null), 401, "UNAUTHORIZED");
	});

	test.each(KINDS)(
		"403 STEAM_ACCOUNT_REQUIRED on /%s without a linked Steam account",
		async (kind) => {
			const owner = await makeUser();
			const noSteam = await steamlessUser();
			const post = await newPost(kind, owner);
			await expectError(
				await comment(kind, post, noSteam),
				403,
				"STEAM_ACCOUNT_REQUIRED"
			);
			expect((await threadPage(kind, post)).items).toEqual([]);
		}
	);

	test.each(KINDS)(
		"400 on /%s for a body outside the contract, HTML or money, and a bad id",
		async (kind) => {
			const owner = await makeUser();
			const trader = await makeUser();
			const post = await newPost(kind, owner);
			for (const body of [
				{},
				{ body: "" },
				{ body: "   " },
				{ body: "x".repeat(MAX_COMMENT_LENGTH + 1) },
				{ authorId: owner.id, body: "2 keys?" },
				{ body: "Nice <b>hat</b>" },
				{ body: "<img src=x onerror=alert(1)>" },
				{ body: "Bell \u0007 here" },
				{ body: "I can pay $20 on PayPal" },
			]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(
					await comment(kind, post, trader, body),
					400,
					"VALIDATION_ERROR"
				);
			}
			await expectError(
				await comment(kind, { id: BAD_ID }, trader),
				400,
				"VALIDATION_ERROR"
			);
			expect(await readPost(kind, post)).toEqual(post);
		}
	);

	test.each(KINDS)(
		"404 on /%s for an unknown post and for one hidden from the commenter",
		async (kind) => {
			const owner = await makeUser();
			const trader = await makeUser();
			const moderator = await makeUser("mod");
			const hidden = await newPost(kind, owner);
			await setHidden(moderator, "posts", hidden.id);
			for (const post of [{ id: UNKNOWN_ID }, hidden]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(await comment(kind, post, trader), 404, "NOT_FOUND");
			}
		}
	);

	test.each(KINDS)(
		"409 on /%s for a closed post, a hidden one (its owner) and a full thread",
		async (kind) => {
			const owner = await makeUser();
			const trader = await makeUser();
			const moderator = await makeUser("mod");
			const closed = await newPost(kind, owner);
			await ok(await onPost("POST", kind, closed, owner, "/close"));
			await expectError(
				await comment(kind, closed, trader),
				409,
				"POST_CLOSED"
			);

			const hidden = await newPost(kind, owner);
			await setHidden(moderator, "posts", hidden.id);
			await expectError(await comment(kind, hidden, owner), 409, "POST_HIDDEN");

			const full = await newPost(kind, owner);
			await db.Tf2TradePostModel.updateOne(
				{ _id: full.id },
				{ $set: { commentCount: MAX_POST_COMMENTS } }
			);
			await expectError(
				await comment(kind, full, trader),
				409,
				"COMMENT_LIMIT"
			);
			expect((await readPost(kind, full)).commentCount).toBe(MAX_POST_COMMENTS);
		}
	);

	test.each(KINDS)("429 on /%s past the commenter's limit", async (kind) => {
		const owner = await makeUser();
		const trader = await makeUser();
		const post = await newPost(kind, owner);
		await exhaustLimit("comment", trader);
		await expectError(await comment(kind, post, trader), 429, "RATE_LIMITED");
	});
});
