// The moderators' side of the Outpost over HTTP
// (/api/tf2/trading/moderation), part 1: who may use it and the report queue.
// Staff only (hype role mod and up): signed out answers 401, any other
// account 403. Decisions on posts and comments: moderation-decisions.routes.test.ts.
import { describe, expect, test } from "bun:test";
import type { ReportPage } from "@hype/contracts/tf2-trading/moderation";
import { reportPageSchema } from "@hype/contracts/tf2-trading/moderation";

import {
	call,
	exhaustLimit,
	expectError,
	expectShape,
	fileReport,
	makeUser,
	ok,
	postBuyOrder,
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
	threadOf,
	UNKNOWN_ID,
} from "./testing/moderation";

registerOutpostSuite();

describe("staff only", () => {
	const routes: [string, string, unknown][] = [
		["GET", "/moderation/reports", undefined],
		["PUT", `/moderation/posts/${UNKNOWN_ID}/visibility`, { hidden: true }],
		["PUT", `/moderation/comments/${UNKNOWN_ID}/visibility`, { hidden: true }],
		["POST", `/moderation/comments/${UNKNOWN_ID}/delete`, { reason: "Spam" }],
	];

	test.each(routes)(
		"%s %s: 401 signed out, 403 for a trader",
		async (method, path, body) => {
			const trader = await makeUser();
			await expectError(
				await call(method, path, null, { body }),
				401,
				"UNAUTHORIZED"
			);
			await expectError(
				await call(method, path, trader, { body }),
				403,
				"FORBIDDEN"
			);
		}
	);

	test("a trader cannot hide or delete on a real target, their own included", async () => {
		const owner = await makeUser();
		const { comment, listing } = await listingWithComment(owner, owner);
		await expectError(
			await setVisibility(owner, "posts", listing.id, { hidden: true }),
			403,
			"FORBIDDEN"
		);
		await expectError(
			await setVisibility(owner, "comments", comment.id),
			403,
			"FORBIDDEN"
		);
		await expectError(await removeComment(owner, comment.id), 403, "FORBIDDEN");
		expect(await listingOf(listing)).toEqual({ ...listing, commentCount: 1 });
		expect(await threadOf(listing)).toEqual([comment]);
	});
});

describe("GET /moderation/reports", () => {
	test("200 for a moderator and an admin: open reports, newest first, exact shape", async () => {
		const owner = await makeUser();
		const reporter = await makeUser();
		const moderator = await makeUser("mod");
		const admin = await makeUser("admin");
		const { comment, listing } = await listingWithComment(owner, owner);
		const onPost = await fileReport(reporter, postPath(listing));
		const onComment = await fileReport(reporter, `/comments/${comment.id}`);
		expect(onPost).toEqual({
			createdAt: expect.any(String),
			details: "Posted the same trade ten times",
			id: expect.any(String),
			postId: listing.id,
			reason: "spam",
			reporterId: reporter.id,
			state: "open",
			targetId: listing.id,
			targetKind: "listing",
		});

		for (const staff of [moderator, admin]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			const res = await call("GET", "/moderation/reports", staff);
			const page = expectShape(reportPageSchema, await ok<ReportPage>(res));
			expect(page).toEqual({
				items: expect.any(Array),
				limit: 20,
				page: 1,
				pages: expect.any(Number),
				total: expect.any(Number),
			});
			expect(page.total).toBeGreaterThanOrEqual(2);
			expect(page.items.every((report) => report.state === "open")).toBe(true);
			expect(await reportsBy(staff, reporter)).toEqual([onComment, onPost]);
		}
	});

	test("filters by target kind and by state, and pages by number", async () => {
		const owner = await makeUser();
		const reporter = await makeUser();
		const moderator = await makeUser("mod");
		const { comment, listing } = await listingWithComment(owner, owner);
		const order = await postBuyOrder(owner);
		const onPost = await fileReport(reporter, postPath(listing));
		const onComment = await fileReport(reporter, `/comments/${comment.id}`);
		const onOrder = await fileReport(reporter, postPath(order, "classifieds"));
		expect(onOrder.targetKind).toBe("classified");

		expect(await reportsBy(moderator, reporter, "&targetKind=comment")).toEqual(
			[onComment]
		);
		expect(await reportsBy(moderator, reporter, "&targetKind=listing")).toEqual(
			[onPost]
		);
		expect(
			await reportsBy(moderator, reporter, "&targetKind=classified")
		).toEqual([onOrder]);
		expect(await reportsBy(moderator, reporter, "&state=hidden")).toEqual([]);

		await setHidden(moderator, "posts", listing.id);
		expect(await reportsBy(moderator, reporter, "&state=hidden")).toEqual([
			{ ...onPost, state: "hidden" },
		]);
		expect(await reportsBy(moderator, reporter)).toEqual([onOrder, onComment]);

		const one = await ok<ReportPage>(
			await call("GET", "/moderation/reports?limit=1&page=2", moderator)
		);
		expect(one.items).toHaveLength(1);
		expect([one.limit, one.page]).toEqual([1, 2]);
		expect(one.pages).toBe(one.total);
	});

	test("400 on a query outside the contract", async () => {
		const moderator = await makeUser("mod");
		for (const query of [
			"limit=101",
			"limit=0",
			"page=0",
			"page=10001",
			"state=pending",
			"targetKind=trader",
			"reporterId=x",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(
				await call("GET", `/moderation/reports?${query}`, moderator),
				400,
				"VALIDATION_ERROR"
			);
		}
	});

	test("429 past the moderator's read limit", async () => {
		const moderator = await makeUser("mod");
		await exhaustLimit("read", moderator);
		await expectError(
			await call("GET", "/moderation/reports", moderator),
			429,
			"RATE_LIMITED"
		);
	});
});
