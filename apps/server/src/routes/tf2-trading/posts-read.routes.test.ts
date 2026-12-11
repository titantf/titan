// Reading posts over HTTP, for listings and classifieds alike: the caller's
// own posts (GET /:kind/mine, hidden ones included) and one post by its id
// (GET /:kind/:id, public; a hidden post exists for its owner and the
// moderators only).
import { describe, expect, test } from "bun:test";

import {
	call,
	exhaustLimit,
	expectError,
	makeUser,
	ok,
	registerOutpostSuite,
	setHidden,
} from "./testing/kit";
import { UNKNOWN_ID } from "./testing/moderation";
import type { AnyPage } from "./testing/posts";
import {
	BAD_ID,
	expectPost,
	expectPostPage,
	freshAddress,
	KINDS,
	newPost,
	onPost,
	readPost,
} from "./testing/posts";

registerOutpostSuite();

describe("GET /:kind/mine", () => {
	test.each(KINDS)("401 signed out on /%s", async (kind) => {
		await expectError(await call("GET", `/${kind}/mine`), 401, "UNAUTHORIZED");
	});

	test.each(KINDS)(
		"200 on /%s: the caller's own posts only, hidden ones included, exact shape",
		async (kind) => {
			const owner = await makeUser();
			const other = await makeUser();
			const moderator = await makeUser("mod");
			const first = await newPost(kind, owner);
			const hidden = await newPost(kind, owner);
			await setHidden(moderator, "posts", hidden.id);
			const closed = await newPost(kind, owner);
			await ok(await onPost("POST", kind, closed, owner, "/close"));
			await newPost(kind, other);

			const res = await call("GET", `/${kind}/mine`, owner);
			const live = expectPostPage(kind, await ok<AnyPage>(res));
			expect(live).toEqual({
				items: [{ ...hidden, hidden: true, hiddenReason: "Spam" }, first],
				nextCursor: null,
			});

			const finished = expectPostPage(
				kind,
				await ok<AnyPage>(
					await call("GET", `/${kind}/mine?state=closed`, owner)
				)
			);
			expect(finished).toEqual({
				items: [{ ...closed, closedAt: expect.any(String), status: "closed" }],
				nextCursor: null,
			});
		}
	);

	test.each(KINDS)(
		"pages on with the cursor on /%s without overlap",
		async (kind) => {
			const owner = await makeUser();
			const older = await newPost(kind, owner);
			const newer = await newPost(kind, owner);
			const one = await ok<AnyPage>(
				await call("GET", `/${kind}/mine?limit=1`, owner)
			);
			expect(one.items.map((post) => post.id)).toEqual([newer.id]);
			const cursor = encodeURIComponent(one.nextCursor ?? "");
			const two = await ok<AnyPage>(
				await call("GET", `/${kind}/mine?limit=1&cursor=${cursor}`, owner)
			);
			expect(two).toEqual({ items: [older], nextCursor: null });
		}
	);

	test.each(KINDS)(
		"400 on /%s for a query outside the contract (another owner included)",
		async (kind) => {
			const owner = await makeUser();
			const other = await makeUser();
			for (const query of [
				"limit=0",
				"limit=51",
				"state=open",
				"cursor=",
				`ownerId=${other.id}`,
				"userId=x",
			]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(
					await call("GET", `/${kind}/mine?${query}`, owner),
					400,
					"VALIDATION_ERROR"
				);
			}
		}
	);

	test.each(KINDS)("429 past the caller's read limit on /%s", async (kind) => {
		const owner = await makeUser();
		await exhaustLimit("read", owner);
		await expectError(
			await call("GET", `/${kind}/mine`, owner),
			429,
			"RATE_LIMITED"
		);
	});
});

describe("GET /:kind/:id", () => {
	test.each(KINDS)(
		"200 on /%s: public, the same post for everyone, exact shape",
		async (kind) => {
			const owner = await makeUser();
			const reader = await makeUser();
			const post = await newPost(kind, owner);
			for (const viewer of [null, reader, owner]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				const res = await onPost("GET", kind, post, viewer);
				expect(expectPost(kind, await ok(res))).toEqual(post);
			}
		}
	);

	test.each(KINDS)(
		"a hidden post on /%s: 404 to others, shown with the reason to its owner and moderators",
		async (kind) => {
			const owner = await makeUser();
			const reader = await makeUser();
			const moderator = await makeUser("mod");
			const post = await newPost(kind, owner);
			await setHidden(moderator, "posts", post.id);
			for (const viewer of [null, reader]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(
					await onPost("GET", kind, post, viewer),
					404,
					"NOT_FOUND"
				);
			}
			for (const viewer of [owner, moderator]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				const seen = expectPost(kind, await readPost(kind, post, viewer));
				expect(seen).toEqual({ ...post, hidden: true, hiddenReason: "Spam" });
			}
		}
	);

	test.each(KINDS)(
		"400 on /%s for an id that is not one and for any query",
		async (kind) => {
			const owner = await makeUser();
			const post = await newPost(kind, owner);
			for (const path of [
				`/${kind}/${BAD_ID}`,
				`/${kind}/${post.id}?ownerId=${owner.id}`,
				`/${kind}/${post.id}?limit=1`,
			]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(await call("GET", path), 400, "VALIDATION_ERROR");
			}
		}
	);

	test.each(KINDS)(
		"404 on /%s for an unknown id and for a post of the other kind",
		async (kind) => {
			const owner = await makeUser();
			const otherKind = KINDS.find((path) => path !== kind) ?? kind;
			const elsewhere = await newPost(otherKind, owner);
			for (const id of [UNKNOWN_ID, elsewhere.id]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(
					await call("GET", `/${kind}/${id}`, owner),
					404,
					"NOT_FOUND"
				);
			}
		}
	);

	test.each(KINDS)(
		"429 on /%s past the read limit, per account and signed out per address",
		async (kind) => {
			const owner = await makeUser();
			const reader = await makeUser();
			const post = await newPost(kind, owner);
			const ip = freshAddress();
			await exhaustLimit("read", reader);
			await exhaustLimit("read", { ip });
			await expectError(
				await onPost("GET", kind, post, reader),
				429,
				"RATE_LIMITED"
			);
			await expectError(
				await onPost("GET", kind, post, null, "", { ip }),
				429,
				"RATE_LIMITED"
			);
			// Other accounts and addresses keep their own windows.
			expect(await readPost(kind, post, owner)).toEqual(post);
			expect(await readPost(kind, post)).toEqual(post);
		}
	);
});
