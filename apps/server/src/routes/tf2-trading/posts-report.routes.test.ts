// Reporting someone else's post to the moderators over HTTP
// (POST /:kind/:id/report), for listings and classifieds alike: one report per
// reporter and post, plain-text details, never one's own post.
import { describe, expect, test } from "bun:test";
import type { Report } from "@hype/contracts/tf2-trading/moderation";
import {
	MAX_REPORT_DETAILS,
	reportSchema,
} from "@hype/contracts/tf2-trading/moderation";
import type { SessionUser } from "./testing/kit";
import {
	exhaustLimit,
	expectError,
	expectShape,
	makeUser,
	ok,
	registerOutpostSuite,
	setHidden,
} from "./testing/kit";
import { reportsBy, UNKNOWN_ID } from "./testing/moderation";
import type { KindPath } from "./testing/posts";
import { BAD_ID, KINDS, newPost, onPost, targetKindOf } from "./testing/posts";

registerOutpostSuite();

const SCAM = { details: "Asked me to pay through PayPal", reason: "scam" };

const report = (
	kind: KindPath,
	post: { id: string },
	user: SessionUser | null,
	body: unknown = SCAM
) => onPost("POST", kind, post, user, "/report", { body });

describe("POST /:kind/:id/report", () => {
	test.each(KINDS)(
		"201 on /%s: an open report on the post, exact shape, in the moderators' queue",
		async (kind) => {
			const owner = await makeUser();
			const reporter = await makeUser();
			const moderator = await makeUser("mod");
			const post = await newPost(kind, owner);
			const res = await report(kind, post, reporter);
			const filed = expectShape(reportSchema, await ok<Report>(res, 201));
			expect(filed).toEqual({
				createdAt: expect.any(String),
				details: SCAM.details,
				id: expect.any(String),
				postId: post.id,
				reason: "scam",
				reporterId: reporter.id,
				state: "open",
				targetId: post.id,
				targetKind: targetKindOf(kind),
			});
			expect(await reportsBy(moderator, reporter)).toEqual([filed]);
		}
	);

	test.each(KINDS)(
		"201 on /%s without details: they read as empty",
		async (kind) => {
			const owner = await makeUser();
			const reporter = await makeUser();
			const post = await newPost(kind, owner);
			const filed = await ok<Report>(
				await report(kind, post, reporter, { reason: "spam" }),
				201
			);
			expect([filed.reason, filed.details]).toEqual(["spam", ""]);
		}
	);

	test.each(KINDS)("401 on /%s signed out", async (kind) => {
		const owner = await makeUser();
		const post = await newPost(kind, owner);
		await expectError(await report(kind, post, null), 401, "UNAUTHORIZED");
	});

	test.each(KINDS)(
		"400 OWN_CONTENT on /%s: the owner cannot report their own post",
		async (kind) => {
			const owner = await makeUser();
			const moderator = await makeUser("mod");
			const post = await newPost(kind, owner);
			await expectError(await report(kind, post, owner), 400, "OWN_CONTENT");
			expect(await reportsBy(moderator, owner)).toEqual([]);
		}
	);

	test.each(KINDS)(
		"409 ALREADY_REPORTED on /%s for a second report by the same user",
		async (kind) => {
			const owner = await makeUser();
			const reporter = await makeUser();
			const post = await newPost(kind, owner);
			await ok(await report(kind, post, reporter), 201);
			await expectError(
				await report(kind, post, reporter, { reason: "spam" }),
				409,
				"ALREADY_REPORTED"
			);
		}
	);

	test.each(KINDS)(
		"400 on /%s for a body outside the contract, HTML included, and a bad id",
		async (kind) => {
			const owner = await makeUser();
			const reporter = await makeUser();
			const post = await newPost(kind, owner);
			for (const body of [
				{},
				{ reason: "fraud" },
				{ details: "No reason given" },
				{ reason: "spam", targetId: post.id },
				{ details: "x".repeat(MAX_REPORT_DETAILS + 1), reason: "spam" },
				{ details: "He sent <a href='x'>this link</a>", reason: "scam" },
				{ details: "Hidden \u0007 bell", reason: "other" },
			]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(
					await report(kind, post, reporter, body),
					400,
					"VALIDATION_ERROR"
				);
			}
			await expectError(
				await report(kind, { id: BAD_ID }, reporter),
				400,
				"VALIDATION_ERROR"
			);
		}
	);

	test.each(KINDS)(
		"404 on /%s for an unknown id and for a post hidden from the reporter",
		async (kind) => {
			const owner = await makeUser();
			const reporter = await makeUser();
			const moderator = await makeUser("mod");
			const hidden = await newPost(kind, owner);
			await setHidden(moderator, "posts", hidden.id);
			for (const post of [{ id: UNKNOWN_ID }, hidden]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(await report(kind, post, reporter), 404, "NOT_FOUND");
			}
		}
	);

	test.each(KINDS)(
		"429 on /%s past the reporter's hourly report limit",
		async (kind) => {
			const owner = await makeUser();
			const reporter = await makeUser();
			const post = await newPost(kind, owner);
			await exhaustLimit("report", reporter);
			await expectError(
				await report(kind, post, reporter),
				429,
				"RATE_LIMITED"
			);
		}
	);
});
