// Reporting someone else's comment to the moderators over HTTP
// (POST /comments/:id/report), under listings and classifieds alike: one
// report per reporter and comment, plain-text details, never one's own.
import { describe, expect, test } from "bun:test";
import type { Report } from "@hype/contracts/tf2-trading/moderation";
import {
	MAX_REPORT_DETAILS,
	reportSchema,
} from "@hype/contracts/tf2-trading/moderation";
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
import { reportsBy, UNKNOWN_ID } from "./testing/moderation";
import { BAD_ID, commentPath, KINDS, postWithComment } from "./testing/posts";

registerOutpostSuite();

const SCAM = { details: "Sent a fake trade link", reason: "scam" };

const report = (
	user: SessionUser | null,
	comment: { id: string },
	body: unknown = SCAM
) => call("POST", `${commentPath(comment)}/report`, user, { body });

describe("POST /comments/:id/report", () => {
	test.each(KINDS)(
		"201 under /%s: an open report on the comment, exact shape, in the moderators' queue",
		async (kind) => {
			const owner = await makeUser();
			const author = await makeUser();
			const reporter = await makeUser();
			const moderator = await makeUser("mod");
			const { comment, post } = await postWithComment(kind, owner, author);
			const res = await report(reporter, comment);
			const filed = expectShape(reportSchema, await ok<Report>(res, 201));
			expect(filed).toEqual({
				createdAt: expect.any(String),
				details: SCAM.details,
				id: expect.any(String),
				postId: post.id,
				reason: "scam",
				reporterId: reporter.id,
				state: "open",
				targetId: comment.id,
				targetKind: "comment",
			});
			expect(await reportsBy(moderator, reporter)).toEqual([filed]);
		}
	);

	test.each(KINDS)(
		"201 under /%s from the post's owner on a trader's comment",
		async (kind) => {
			const owner = await makeUser();
			const author = await makeUser();
			const { comment } = await postWithComment(kind, owner, author);
			const filed = await ok<Report>(
				await report(owner, comment, { reason: "offensive" }),
				201
			);
			expect([filed.reporterId, filed.details]).toEqual([owner.id, ""]);
		}
	);

	test.each(KINDS)("401 under /%s signed out", async (kind) => {
		const owner = await makeUser();
		const { comment } = await postWithComment(kind, owner, owner);
		await expectError(await report(null, comment), 401, "UNAUTHORIZED");
	});

	test.each(KINDS)(
		"400 OWN_CONTENT under /%s: the author cannot report their own comment",
		async (kind) => {
			const owner = await makeUser();
			const author = await makeUser();
			const moderator = await makeUser("mod");
			const { comment } = await postWithComment(kind, owner, author);
			await expectError(await report(author, comment), 400, "OWN_CONTENT");
			expect(await reportsBy(moderator, author)).toEqual([]);
		}
	);

	test.each(KINDS)(
		"409 ALREADY_REPORTED under /%s for a second report by the same user",
		async (kind) => {
			const owner = await makeUser();
			const reporter = await makeUser();
			const { comment } = await postWithComment(kind, owner, owner);
			await ok(await report(reporter, comment), 201);
			await expectError(
				await report(reporter, comment, { reason: "spam" }),
				409,
				"ALREADY_REPORTED"
			);
		}
	);

	test.each(KINDS)(
		"400 under /%s for a body outside the contract, HTML included, and a bad id",
		async (kind) => {
			const owner = await makeUser();
			const reporter = await makeUser();
			const { comment } = await postWithComment(kind, owner, owner);
			for (const body of [
				{},
				{ reason: "rude" },
				{ details: "No reason given" },
				{ reason: "spam", postId: comment.postId },
				{ details: "x".repeat(MAX_REPORT_DETAILS + 1), reason: "spam" },
				{ details: "Look: <iframe src=x></iframe>", reason: "scam" },
				{ details: "Hidden \u0007 bell", reason: "other" },
			]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(
					await report(reporter, comment, body),
					400,
					"VALIDATION_ERROR"
				);
			}
			await expectError(
				await report(reporter, { id: BAD_ID }),
				400,
				"VALIDATION_ERROR"
			);
		}
	);

	test.each(KINDS)(
		"404 under /%s for an unknown, a hidden and a deleted comment",
		async (kind) => {
			const owner = await makeUser();
			const author = await makeUser();
			const reporter = await makeUser();
			const moderator = await makeUser("mod");
			const hidden = await postWithComment(kind, owner, author);
			await setHidden(moderator, "comments", hidden.comment.id);
			const deleted = await postWithComment(kind, owner, author);
			await ok(await call("DELETE", commentPath(deleted.comment), author));
			for (const comment of [
				{ id: UNKNOWN_ID },
				hidden.comment,
				deleted.comment,
			]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request after another
				await expectError(await report(reporter, comment), 404, "NOT_FOUND");
			}
		}
	);

	test.each(KINDS)(
		"429 under /%s past the reporter's hourly report limit",
		async (kind) => {
			const owner = await makeUser();
			const reporter = await makeUser();
			const { comment } = await postWithComment(kind, owner, owner);
			await exhaustLimit("report", reporter);
			await expectError(await report(reporter, comment), 429, "RATE_LIMITED");
		}
	);
});
