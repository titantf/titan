// Bookmarked trades over HTTP: the caller's own list and ids
// (/api/tf2/trading/bookmarks), taking over a browser's bookmarks, and
// setting or clearing one on a listing or an order (PUT /:id/bookmark).
// Every route needs a sign-in and only ever touches the caller's own rows.
import { describe, expect, test } from "bun:test";

import {
	type BookmarkIds,
	type BookmarkImportResult,
	type BookmarkPage,
	type BookmarkState,
	bookmarkIdsSchema,
	bookmarkImportResultSchema,
	bookmarkPageSchema,
	bookmarkStateSchema,
	MAX_BOOKMARKS,
} from "@hype/contracts/tf2-trading/bookmarks";

import {
	call,
	db,
	exhaustLimit,
	expectError,
	expectShape,
	makeUser,
	ok,
	postBuyOrder,
	postListing,
	postPath,
	registerOutpostSuite,
	type SessionUser,
	setHidden,
} from "./testing/kit";

registerOutpostSuite();

const UNKNOWN_ID = "0123456789abcdef01234567";
const KINDS = ["listings", "classifieds"] as const;

/** A well-formed id that names no post. */
const newId = (): string => new db.mongoose.Types.ObjectId().toString();

const putBookmark = (
	user: SessionUser | null,
	post: { id: string },
	body: unknown = { bookmarked: true },
	kind = "listings"
) => call("PUT", `${postPath(post, kind)}/bookmark`, user, { body });

/** Sets `user`'s bookmark on a post. */
async function bookmark(
	user: SessionUser,
	post: { id: string },
	kind = "listings"
): Promise<void> {
	await ok(await putBookmark(user, post, { bookmarked: true }, kind));
}

const listOf = async (user: SessionUser, query = ""): Promise<BookmarkPage> =>
	ok<BookmarkPage>(await call("GET", `/bookmarks${query}`, user));

const idsOf = async (user: SessionUser): Promise<string[]> =>
	(await ok<BookmarkIds>(await call("GET", "/bookmarks/ids", user))).ids;

const importIds = (user: SessionUser | null, body: unknown) =>
	call("POST", "/bookmarks/import", user, { body });

/** Fills `user`'s bookmarks to the cap with rows on posts long gone. */
async function fillBookmarks(user: SessionUser): Promise<void> {
	await db.Tf2TradeBookmarkModel.insertMany(
		Array.from({ length: MAX_BOOKMARKS }, () => ({
			kind: "listing",
			postId: newId(),
			userId: user.id,
		}))
	);
}

describe("GET /bookmarks", () => {
	test("401 signed out", async () => {
		await expectError(await call("GET", "/bookmarks"), 401, "UNAUTHORIZED");
	});

	test("200: the caller's bookmarks, newest first, each with its post, exact shape", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const listing = await postListing(owner);
		const order = await postBuyOrder(owner);
		await bookmark(reader, listing);
		await bookmark(reader, order, "classifieds");

		const res = await call("GET", "/bookmarks", reader);
		const page = expectShape(bookmarkPageSchema, await ok<BookmarkPage>(res));
		expect(page).toEqual({
			items: [
				{
					bookmarkedAt: expect.any(String),
					kind: "classified",
					post: order,
					postId: order.id,
				},
				{
					bookmarkedAt: expect.any(String),
					kind: "listing",
					post: listing,
					postId: listing.id,
				},
			],
			nextCursor: null,
		});
	});

	test("filters by kind and pages on with the cursor", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const listing = await postListing(owner);
		const order = await postBuyOrder(owner);
		await bookmark(reader, listing);
		await bookmark(reader, order, "classifieds");

		const listings = await listOf(reader, "?kind=listing");
		expect(listings.items.map((item) => item.postId)).toEqual([listing.id]);
		const orders = await listOf(reader, "?kind=classified");
		expect(orders.items.map((item) => item.postId)).toEqual([order.id]);

		const one = await listOf(reader, "?limit=1");
		expect(one.items.map((item) => item.postId)).toEqual([order.id]);
		expect(one.nextCursor).toEqual(expect.any(String));
		const two = await listOf(
			reader,
			`?limit=1&cursor=${encodeURIComponent(one.nextCursor ?? "")}`
		);
		expect(two.items.map((item) => item.postId)).toEqual([listing.id]);
		expect(two.nextCursor).toBeNull();
	});

	test("a post a moderator hid reads null to all but its owner", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const moderator = await makeUser("mod");
		const listing = await postListing(owner);
		await bookmark(reader, listing);
		await bookmark(owner, listing);
		await setHidden(moderator, "posts", listing.id);

		const theirs = expectShape(bookmarkPageSchema, await listOf(reader));
		expect(theirs.items).toEqual([
			{
				bookmarkedAt: expect.any(String),
				kind: "listing",
				post: null,
				postId: listing.id,
			},
		]);
		const own = await listOf(owner);
		expect(own.items[0]?.post).toEqual({
			...listing,
			hidden: true,
			hiddenReason: "Spam",
		});
	});

	test("one account's bookmarks are never in another's list", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const other = await makeUser();
		await bookmark(reader, await postListing(owner));
		expect(await listOf(other)).toEqual({ items: [], nextCursor: null });
		expect(await idsOf(other)).toEqual([]);
	});

	test("400 on a query outside the contract", async () => {
		const reader = await makeUser();
		for (const query of ["limit=51", "limit=0", "kind=comment", "userId=x"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(
				await call("GET", `/bookmarks?${query}`, reader),
				400,
				"VALIDATION_ERROR"
			);
		}
	});

	test("429 past the caller's read limit", async () => {
		const reader = await makeUser();
		await exhaustLimit("read", reader);
		await expectError(
			await call("GET", "/bookmarks", reader),
			429,
			"RATE_LIMITED"
		);
	});
});

describe("GET /bookmarks/ids", () => {
	test("401 signed out", async () => {
		await expectError(await call("GET", "/bookmarks/ids"), 401, "UNAUTHORIZED");
	});

	test("200: every post id the caller bookmarked, newest first, exact shape", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const listing = await postListing(owner);
		const order = await postBuyOrder(owner);
		await bookmark(reader, listing);
		await bookmark(reader, order, "classifieds");
		const res = await call("GET", "/bookmarks/ids", reader);
		const body = expectShape(bookmarkIdsSchema, await ok<BookmarkIds>(res));
		expect(body).toEqual({ ids: [order.id, listing.id] });
	});

	test("400 on any query: the ids take none", async () => {
		const reader = await makeUser();
		for (const query of ["limit=1", "userId=x"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(
				await call("GET", `/bookmarks/ids?${query}`, reader),
				400,
				"VALIDATION_ERROR"
			);
		}
	});

	test("429 past the caller's read limit", async () => {
		const reader = await makeUser();
		await exhaustLimit("read", reader);
		await expectError(
			await call("GET", "/bookmarks/ids", reader),
			429,
			"RATE_LIMITED"
		);
	});
});

describe("POST /bookmarks/import", () => {
	test("401 signed out", async () => {
		await expectError(
			await importIds(null, { ids: [UNKNOWN_ID] }),
			401,
			"UNAUTHORIZED"
		);
	});

	test("400 on a body outside the contract", async () => {
		const reader = await makeUser();
		const bodies: unknown[] = [
			{},
			{ ids: [] },
			{ ids: Array.from({ length: MAX_BOOKMARKS + 1 }, newId) },
			{ ids: ["not-an-id"] },
			{ ids: [UNKNOWN_ID], userId: reader.id },
		];
		for (const body of bodies) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(await importIds(reader, body), 400, "VALIDATION_ERROR");
		}
	});

	test("200: new ids are kept, unknown and hidden ones skipped, exact shape", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const other = await makeUser();
		const moderator = await makeUser("mod");
		const fresh = await postListing(owner);
		const order = await postBuyOrder(owner);
		const kept = await postListing(owner);
		const hidden = await postListing(owner);
		await bookmark(reader, kept);
		await bookmark(other, kept);
		await setHidden(moderator, "posts", hidden.id);

		const res = await importIds(reader, {
			ids: [fresh.id, fresh.id, order.id, kept.id, hidden.id, UNKNOWN_ID],
		});
		const result = expectShape(
			bookmarkImportResultSchema,
			await ok<BookmarkImportResult>(res)
		);
		// The id already bookmarked counts as neither added nor skipped.
		expect(result).toEqual({ added: 2, skipped: 2 });
		expect([...(await idsOf(reader))].sort()).toEqual(
			[fresh.id, order.id, kept.id].sort()
		);
		const page = await listOf(reader, "?kind=classified");
		expect(page.items.map((item) => item.postId)).toEqual([order.id]);
		// Another account's bookmarks are untouched.
		expect(await idsOf(other)).toEqual([kept.id]);

		// Sent again, it adds nothing.
		expect(
			await ok<BookmarkImportResult>(
				await importIds(reader, { ids: [fresh.id, order.id] })
			)
		).toEqual({ added: 0, skipped: 0 });
	});

	test("keeps the browser's order, newest first, whatever the posts' age", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const oldest = await postListing(owner);
		const middle = await postListing(owner);
		const newest = await postListing(owner);
		const ids = [middle.id, newest.id, oldest.id];

		await ok(await importIds(reader, { ids }));
		expect(await idsOf(reader)).toEqual(ids);
		const page = await listOf(reader);
		expect(page.items.map((item) => item.postId)).toEqual(ids);
	});

	test("409 BOOKMARK_LIMIT when the import would pass the cap, nothing kept", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const listing = await postListing(owner);
		await fillBookmarks(reader);
		await expectError(
			await importIds(reader, { ids: [listing.id] }),
			409,
			"BOOKMARK_LIMIT"
		);
		expect(await idsOf(reader)).not.toContain(listing.id);
	});

	test("429 past the caller's hourly import limit", async () => {
		const reader = await makeUser();
		await exhaustLimit("bookmarkImport", reader);
		await expectError(
			await importIds(reader, { ids: [UNKNOWN_ID] }),
			429,
			"RATE_LIMITED"
		);
	});
});

describe("PUT /listings/:id/bookmark and /classifieds/:id/bookmark", () => {
	test.each(KINDS)("401 signed out on /%s", async (kind) => {
		await expectError(
			await putBookmark(null, { id: UNKNOWN_ID }, { bookmarked: true }, kind),
			401,
			"UNAUTHORIZED"
		);
	});

	test("400 on a body or an id outside the contract", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const listing = await postListing(owner);
		const bodies: unknown[] = [
			{},
			{ bookmarked: "yes" },
			{ bookmarked: true, userId: owner.id },
		];
		for (const body of bodies) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(
				await putBookmark(reader, listing, body),
				400,
				"VALIDATION_ERROR"
			);
		}
		await expectError(
			await putBookmark(reader, { id: "nope" }),
			400,
			"VALIDATION_ERROR"
		);
		expect(await idsOf(reader)).toEqual([]);
	});

	test("200: set and cleared with the wanted state, a retry changes nothing, exact shape", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const listing = await postListing(owner);
		const order = await postBuyOrder(owner);
		for (const [post, kind] of [
			[listing, "listings"],
			[order, "classifieds"],
		] as const) {
			for (const bookmarked of [true, true, false, false]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				const res = await putBookmark(reader, post, { bookmarked }, kind);
				const state = expectShape(
					bookmarkStateSchema,
					await ok<BookmarkState>(res)
				);
				expect(state).toEqual({ bookmarked, postId: post.id });
				expect(await idsOf(reader)).toEqual(bookmarked ? [post.id] : []);
			}
		}
		// The owner of the post has no bookmark from any of this.
		expect(await idsOf(owner)).toEqual([]);
	});

	test("404 for an unknown id, a hidden post and a post of the other kind", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const moderator = await makeUser("mod");
		const listing = await postListing(owner);
		const order = await postBuyOrder(owner);
		const hidden = await postListing(owner);
		await setHidden(moderator, "posts", hidden.id);

		await expectError(
			await putBookmark(reader, { id: UNKNOWN_ID }),
			404,
			"NOT_FOUND"
		);
		await expectError(await putBookmark(reader, hidden), 404, "NOT_FOUND");
		await expectError(
			await putBookmark(reader, listing, { bookmarked: true }, "classifieds"),
			404,
			"NOT_FOUND"
		);
		await expectError(await putBookmark(reader, order), 404, "NOT_FOUND");
		expect(await idsOf(reader)).toEqual([]);
	});

	test("clearing always works, also once the post is hidden", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const moderator = await makeUser("mod");
		const listing = await postListing(owner);
		await bookmark(reader, listing);
		await setHidden(moderator, "posts", listing.id);
		expect(
			await ok<BookmarkState>(
				await putBookmark(reader, listing, { bookmarked: false })
			)
		).toEqual({ bookmarked: false, postId: listing.id });
		expect(await idsOf(reader)).toEqual([]);
	});

	test("409 BOOKMARK_LIMIT at the cap; clearing still works", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const listing = await postListing(owner);
		const order = await postBuyOrder(owner);
		await fillBookmarks(reader);
		await expectError(
			await putBookmark(reader, listing),
			409,
			"BOOKMARK_LIMIT"
		);
		await expectError(
			await putBookmark(reader, order, { bookmarked: true }, "classifieds"),
			409,
			"BOOKMARK_LIMIT"
		);
		const [first = ""] = await idsOf(reader);
		await ok(await putBookmark(reader, { id: first }, { bookmarked: false }));
		await ok(await putBookmark(reader, listing));
		expect(await idsOf(reader)).toContain(listing.id);
	});

	test.each(KINDS)(
		"429 past the caller's bookmark limit on /%s",
		async (kind) => {
			const reader = await makeUser();
			await exhaustLimit("bookmark", reader);
			await expectError(
				await putBookmark(
					reader,
					{ id: UNKNOWN_ID },
					{ bookmarked: true },
					kind
				),
				429,
				"RATE_LIMITED"
			);
		}
	);
});
