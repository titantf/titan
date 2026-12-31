// What a content report is about (#529), end to end through the app: the
// report's page has the reported text (removed content too), its author, how
// many other open reports are about it, and what this staff member may do. The
// staff routes of /admin/posts and /admin/forum remove and restore it.
import { describe, expect, test } from "bun:test";
import type { ReportDetail } from "@hype/contracts/admin-reports";
import {
	ForumCommentModel,
	ForumThreadModel,
	mongoose,
	PostModel,
	ReplyModel,
	RevisionModel,
	TICKET_STATUS,
	type TicketRefType,
	type TicketStatus,
	TradeRatingModel,
} from "@hype/db";

import { storeOf } from "../../services/support/cases";
import type { SessionUser } from "../../testing/session-users";
import { loadParityAdminSuite } from "../admin/parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();

const SOCIAL_STAFF = "/api/social/staff/content";
const FORUM_STAFF = "/api/forum/staff";
const NO_ACTION = { remove: false, restore: false };

let nextNumber = 8900;

/** A report by a new player about `type` `id`; returns its number. */
async function report(
	type: TicketRefType,
	id: string,
	status: TicketStatus = TICKET_STATUS.open
) {
	const reporter = await makeUser("user");
	nextNumber += 1;
	const category = "Report Post";
	await storeOf(category).records.create({
		category,
		message: "This breaks the rules",
		number: nextNumber,
		ref: { id, type },
		status,
		subject: `Content report ${nextNumber}`,
		userId: reporter.id,
	});
	return nextNumber;
}

async function contentOf(number: number, user: SessionUser = staff.mod) {
	const res = await call("GET", `/api/support/admin/reports/${number}`, {
		user,
	});
	expect(res.status).toBe(200);
	return ((await res.json()) as ReportDetail).content;
}

const act = async (path: string) =>
	(
		await call("POST", path, {
			body: { reason: "Insults a player" },
			user: staff.mod,
		})
	).status;

async function makePost(
	author: SessionUser,
	fields: Record<string, unknown> = {}
) {
	const post = await PostModel.create({
		authorId: author.id,
		authorSteamId: author.steamId,
		message: "A reported post",
		...fields,
	});
	return String(post._id);
}

async function makeThread(author: SessionUser) {
	const thread = await ForumThreadModel.create({
		authorId: author.id,
		message: "A reported thread",
		steamId: author.steamId,
		title: "Reported title",
	});
	return String(thread._id);
}

describe("the content of a report (#529)", () => {
	test("a post: text, author, and the staff routes remove and restore it", async () => {
		const author = await makeUser("user", "Reported Author");
		const id = await makePost(author);
		const number = await report("post", id);
		expect(await contentOf(number)).toMatchObject({
			item: {
				author: { id: author.id, name: "Reported Author", role: "user" },
				can: { remove: true, restore: false },
				id,
				staffKind: "post",
				state: "visible",
				text: "A reported post",
			},
			otherOpenReports: 0,
			type: "post",
		});

		expect(await act(`${SOCIAL_STAFF}/post/${id}/remove`)).toBe(200);
		expect(await contentOf(number)).toMatchObject({
			item: {
				can: { remove: false, restore: true },
				removalReason: "Insults a player",
				removedBy: { id: staff.mod.id },
				state: "removedByStaff",
				text: "A reported post",
			},
		});

		expect(await act(`${SOCIAL_STAFF}/post/${id}/restore`)).toBe(200);
		expect((await contentOf(number))?.item?.state).toBe("visible");
	});

	test("says when the author edited it after all, a quick fix too", async () => {
		const author = await makeUser("user");
		const id = await makePost(author);
		const number = await report("post", id);
		expect((await contentOf(number))?.item?.editedAt).toBeUndefined();

		const edit = await call("PATCH", `/api/social/posts/${id}`, {
			body: { content: "Nothing to see here" },
			user: author,
		});
		expect(edit.status).toBe(200);
		const kept = await RevisionModel.findOne({ targetId: id }).lean();
		expect(kept?.message).toBe("A reported post");
		expect((await contentOf(number))?.item).toMatchObject({
			editedAt: kept?.createdAt.toISOString(),
			text: "Nothing to see here",
		});
	});

	test("counts the other open reports about the same comment only", async () => {
		const author = await makeUser("user");
		const postId = await makePost(author);
		const comment = async (message: string) => {
			const doc = await ReplyModel.create({
				authorId: author.id,
				authorSteamId: author.steamId,
				message,
				postId,
			});
			return String(doc._id);
		};
		const id = await comment("A reported comment");
		const number = await report("comment", id);
		await report("comment", id);
		await report("comment", id);
		await report("comment", id, TICKET_STATUS.closed);
		await report("comment", await comment("Another comment"));
		await report("post", postId);
		expect(await contentOf(number)).toMatchObject({
			item: {
				can: { remove: true, restore: false },
				staffKind: "comment",
				text: "A reported comment",
			},
			otherOpenReports: 2,
			type: "comment",
		});
	});

	test("a forum thread and a reply in it", async () => {
		const author = await makeUser("user");
		const threadId = await makeThread(author);
		const thread = await report("forum_thread", threadId);
		expect(await contentOf(thread)).toMatchObject({
			item: {
				can: { remove: true, restore: false },
				staffKind: "thread",
				text: "A reported thread",
				title: "Reported title",
			},
			type: "forum_thread",
		});
		expect(await act(`${FORUM_STAFF}/threads/${threadId}/remove`)).toBe(200);
		expect((await contentOf(thread))?.item).toMatchObject({
			can: { remove: false, restore: true },
			state: "removedByStaff",
			text: "A reported thread",
		});

		const reply = await ForumCommentModel.create({
			authorId: author.id,
			message: "A reported reply",
			steamId: author.steamId,
			threadId,
		});
		const number = await report("forum_comment", String(reply._id));
		expect((await contentOf(number))?.item).toMatchObject({
			author: { id: author.id },
			staffKind: "reply",
			text: "A reported reply",
			title: "Reported title",
		});
	});

	test("a report from the old site names the post by its old number", async () => {
		const legacyId = 8_900_529;
		const id = await makePost(await makeUser("user"), { legacyId });
		const old = await report("post", String(legacyId));
		await report("post", id);
		expect(await contentOf(old)).toMatchObject({
			item: { id, text: "A reported post" },
			otherOpenReports: 1,
		});
	});

	test("content that no longer exists has no item, and so no actions", async () => {
		for (const [type, id] of [
			["post", String(new mongoose.Types.ObjectId())],
			["forum_thread", String(new mongoose.Types.ObjectId())],
			["forum_comment", "8900530"],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one report at a time
			const content = await contentOf(await report(type, id));
			expect(content).toEqual({ item: null, otherOpenReports: 0, type });
		}
	});

	test("staff may not act on content of an equal or higher role", async () => {
		const number = await report("post", await makePost(staff.admin));
		expect((await contentOf(number))?.item?.can).toEqual(NO_ACTION);
		const byRoot = await contentOf(number, staff.root);
		expect(byRoot?.item?.can.remove).toBe(true);
	});

	test("a trade rating is shown without an action of its own", async () => {
		const rater = await makeUser("user", "Rater");
		const rated = await makeUser("user");
		const rating = await TradeRatingModel.create({
			comment: "Never paid me",
			counted: true,
			createdAt: new Date(),
			month: "2026-12",
			points: -4,
			ratedId: rated.id,
			raterId: rater.id,
			tradeId: new mongoose.Types.ObjectId(),
			value: "negative",
		});
		const number = await report("trade_rating", String(rating._id));
		expect((await contentOf(number))?.item).toMatchObject({
			author: { id: rater.id, name: "Rater" },
			can: NO_ACTION,
			href: `/u/${rated.steamId}/trades`,
			staffKind: null,
			state: "visible",
			text: "Never paid me",
			title: "Negative",
		});
	});

	test("a report about a player has no content", async () => {
		expect(await contentOf(await report("player", "some cheater"))).toBeNull();
	});
});
