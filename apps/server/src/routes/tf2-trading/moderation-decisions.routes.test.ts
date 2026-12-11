// The moderators' side of the Outpost over HTTP
// (/api/tf2/trading/moderation), part 2: hiding and restoring a post or a
// comment, and deleting a comment for good. Access and the report queue:
// moderation-reports.routes.test.ts.
import { describe, expect, test } from "bun:test";

import type { Classified } from "@hype/contracts/tf2-trading/classified";
import type {
	DeleteResult,
	VisibilityResult,
} from "@hype/contracts/tf2-trading/moderation";
import {
	deleteResultSchema,
	MAX_MODERATION_REASON,
	visibilityResultSchema,
} from "@hype/contracts/tf2-trading/moderation";

import {
	call,
	exhaustLimit,
	expectError,
	expectShape,
	fileReport,
	makeUser,
	ok,
	postBuyOrder,
	postComment,
	postListing,
	postPath,
	registerOutpostSuite,
	setHidden,
} from "./testing/kit";
import {
	listingOf,
	listingWithComment,
	removeComment,
	reportsBy,
	setVisibility,
	TARGETS,
	threadOf,
	UNKNOWN_ID,
} from "./testing/moderation";

registerOutpostSuite();

describe("PUT /moderation/posts/:id/visibility", () => {
	test("200: hides a listing and resolves its open reports, exact shape", async () => {
		const owner = await makeUser();
		const stranger = await makeUser();
		const reporter = await makeUser();
		const moderator = await makeUser("mod");
		const listing = await postListing(owner);
		await fileReport(reporter, postPath(listing));
		await fileReport(stranger, postPath(listing));

		const res = await setVisibility(moderator, "posts", listing.id, {
			hidden: true,
			reason: "  Sold for money elsewhere  ",
		});
		const result = expectShape(
			visibilityResultSchema,
			await ok<VisibilityResult>(res)
		);
		expect(result).toEqual({
			hidden: true,
			hiddenReason: "Sold for money elsewhere",
			id: listing.id,
			resolvedReports: 2,
		});

		// Gone for everyone but its owner and the moderators, who read the reason.
		await expectError(await call("GET", postPath(listing)), 404, "NOT_FOUND");
		await expectError(
			await call("GET", postPath(listing), stranger),
			404,
			"NOT_FOUND"
		);
		const seen = {
			...listing,
			hidden: true,
			hiddenReason: "Sold for money elsewhere",
		};
		expect(await listingOf(listing, owner)).toEqual(seen);
		expect(await listingOf(listing, moderator)).toEqual(seen);
		expect(await reportsBy(moderator, reporter)).toEqual([]);

		// Hidden again with another reason: the reason changes, nothing is left to resolve.
		expect(
			await ok<VisibilityResult>(
				await setVisibility(moderator, "posts", listing.id, { hidden: true })
			)
		).toEqual({
			hidden: true,
			hiddenReason: "",
			id: listing.id,
			resolvedReports: 0,
		});
	});

	test("200: restoring clears the reason; keeping a reported post marks its reports kept", async () => {
		const owner = await makeUser();
		const reporter = await makeUser();
		const admin = await makeUser("admin");
		const order = await postBuyOrder(owner);
		await setHidden(admin, "posts", order.id);
		expect(
			await ok<VisibilityResult>(
				await setVisibility(admin, "posts", order.id, {
					hidden: false,
					reason: "Checked, fine",
				})
			)
		).toEqual({
			hidden: false,
			hiddenReason: null,
			id: order.id,
			resolvedReports: 0,
		});
		const path = postPath(order, "classifieds");
		expect(await ok<Classified>(await call("GET", path))).toEqual(order);

		const report = await fileReport(reporter, path);
		const kept = await ok<VisibilityResult>(
			await setVisibility(admin, "posts", order.id, { hidden: false })
		);
		expect(kept.resolvedReports).toBe(1);
		expect(await reportsBy(admin, reporter, "&state=kept")).toEqual([
			{ ...report, state: "kept" },
		]);
		expect(await ok<Classified>(await call("GET", path))).toEqual(order);
	});
});

describe("PUT /moderation/comments/:id/visibility", () => {
	test("200: hides a comment, resolves its reports and drops the post's count, exact shape", async () => {
		const owner = await makeUser();
		const author = await makeUser();
		const moderator = await makeUser("mod");
		const { comment, listing } = await listingWithComment(owner, author);
		const report = await fileReport(owner, `/comments/${comment.id}`);
		expect((await listingOf(listing)).commentCount).toBe(1);

		const res = await setVisibility(moderator, "comments", comment.id, {
			hidden: true,
			reason: "Off topic",
		});
		const result = expectShape(
			visibilityResultSchema,
			await ok<VisibilityResult>(res)
		);
		expect(result).toEqual({
			hidden: true,
			hiddenReason: "Off topic",
			id: comment.id,
			resolvedReports: 1,
		});
		expect(await reportsBy(moderator, owner, "&state=hidden")).toEqual([
			{ ...report, state: "hidden" },
		]);

		// Out of the public thread and of its author's; still in a moderator's, with the reason.
		expect((await listingOf(listing)).commentCount).toBe(0);
		expect(await threadOf(listing)).toEqual([]);
		expect(await threadOf(listing, author)).toEqual([]);
		expect(await threadOf(listing, moderator)).toEqual([
			{ ...comment, hidden: true, hiddenReason: "Off topic" },
		]);

		// Hidden twice, the count moves once.
		await setHidden(moderator, "comments", comment.id);
		expect((await listingOf(listing)).commentCount).toBe(0);

		expect(
			await ok<VisibilityResult>(
				await setVisibility(moderator, "comments", comment.id, {
					hidden: false,
				})
			)
		).toEqual({
			hidden: false,
			hiddenReason: null,
			id: comment.id,
			resolvedReports: 0,
		});
		expect((await listingOf(listing)).commentCount).toBe(1);
		expect(await threadOf(listing)).toEqual([comment]);
	});
});

describe("PUT /moderation/:target/:id/visibility", () => {
	test.each(TARGETS)("404 for an unknown id on /%s", async (target) => {
		const moderator = await makeUser("mod");
		await expectError(
			await setVisibility(moderator, target, UNKNOWN_ID),
			404,
			"NOT_FOUND"
		);
	});

	test.each(TARGETS)(
		"400 on a body or an id outside the contract on /%s",
		async (target) => {
			const owner = await makeUser();
			const moderator = await makeUser("mod");
			const { comment, listing } = await listingWithComment(owner, owner);
			const id = target === "posts" ? listing.id : comment.id;
			const bodies: unknown[] = [
				{},
				{ reason: "Spam" },
				{ hidden: "yes" },
				{ hidden: true, reason: "x".repeat(MAX_MODERATION_REASON + 1) },
				{ hidden: true, reason: "<b>x</b>" },
				{ hidden: true, moderatorId: owner.id },
			];
			for (const body of bodies) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(
					await setVisibility(moderator, target, id, body),
					400,
					"VALIDATION_ERROR"
				);
			}
			await expectError(
				await setVisibility(moderator, target, "nope"),
				400,
				"VALIDATION_ERROR"
			);
			// Nothing was hidden by a refused request.
			expect(await listingOf(listing)).toEqual({ ...listing, commentCount: 1 });
			expect(await threadOf(listing)).toEqual([comment]);
		}
	);

	test.each(TARGETS)(
		"429 past the moderator's limit on /%s",
		async (target) => {
			const moderator = await makeUser("mod");
			await exhaustLimit("moderation", moderator);
			await expectError(
				await setVisibility(moderator, target, UNKNOWN_ID),
				429,
				"RATE_LIMITED"
			);
		}
	);
});

describe("POST /moderation/comments/:id/delete", () => {
	test("200: the comment is gone for good and its reports are resolved, exact shape", async () => {
		const owner = await makeUser();
		const author = await makeUser();
		const moderator = await makeUser("mod");
		const { comment, listing } = await listingWithComment(owner, author);
		const report = await fileReport(owner, `/comments/${comment.id}`);

		const res = await removeComment(moderator, comment.id);
		const result = expectShape(deleteResultSchema, await ok<DeleteResult>(res));
		expect(result).toEqual({ id: comment.id, resolvedReports: 1 });
		expect(await reportsBy(moderator, owner, "&state=deleted")).toEqual([
			{ ...report, state: "deleted" },
		]);

		// In nobody's read of the thread, a moderator's included.
		for (const reader of [null, author, owner, moderator]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			expect(await threadOf(listing, reader)).toEqual([]);
		}
		expect((await listingOf(listing)).commentCount).toBe(0);

		// Deleted once: a second delete and a later decision find nothing.
		await expectError(
			await removeComment(moderator, comment.id),
			404,
			"NOT_FOUND"
		);
		await expectError(
			await setVisibility(moderator, "comments", comment.id),
			404,
			"NOT_FOUND"
		);
		expect((await listingOf(listing)).commentCount).toBe(0);
	});

	test("200: a hidden comment is deleted without moving the count again", async () => {
		const owner = await makeUser();
		const moderator = await makeUser("mod");
		const { comment, listing } = await listingWithComment(owner, owner);
		await postComment(owner, listing, "Still for trade");
		await setHidden(moderator, "comments", comment.id);
		expect((await listingOf(listing)).commentCount).toBe(1);
		expect(
			await ok<DeleteResult>(await removeComment(moderator, comment.id))
		).toEqual({ id: comment.id, resolvedReports: 0 });
		expect((await listingOf(listing)).commentCount).toBe(1);
		expect(await threadOf(listing, moderator)).toHaveLength(1);
	});

	test("404 for an unknown id", async () => {
		const moderator = await makeUser("mod");
		await expectError(
			await removeComment(moderator, UNKNOWN_ID),
			404,
			"NOT_FOUND"
		);
	});

	test("400 without a reason, or on a body or an id outside the contract", async () => {
		const owner = await makeUser();
		const moderator = await makeUser("mod");
		const { comment, listing } = await listingWithComment(owner, owner);
		const bodies: unknown[] = [
			{},
			{ reason: "" },
			{ reason: "   " },
			{ reason: "x".repeat(MAX_MODERATION_REASON + 1) },
			{ reason: "<script>alert(1)</script>" },
			{ deletedBy: owner.id, reason: "Spam" },
		];
		for (const body of bodies) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(
				await removeComment(moderator, comment.id, body),
				400,
				"VALIDATION_ERROR"
			);
		}
		await expectError(
			await removeComment(moderator, "nope"),
			400,
			"VALIDATION_ERROR"
		);
		expect(await threadOf(listing)).toEqual([comment]);
	});

	test("429 past the moderator's limit", async () => {
		const moderator = await makeUser("mod");
		await exhaustLimit("moderation", moderator);
		await expectError(
			await removeComment(moderator, UNKNOWN_ID),
			429,
			"RATE_LIMITED"
		);
	});
});
