// PATCH /api/forum/comments/:id over HTTP (#1230): who may edit a reply, and
// what stays read-only. The history itself is services/social/edit-history.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ForumComment } from "@hype/contracts/forum";

import { makeReply, makeThread } from "../../testing/staff-content-fixtures";
import {
	call,
	codeOf,
	db,
	getJson,
	logged,
	makeUser,
	newId,
	oid,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-content-harness";

const { BanModel, ForumCommentModel, ForumThreadModel, NotificationModel } = db;

let alice: TestUser;
let bob: TestUser;
let mod: TestUser;
let admin: TestUser;

beforeAll(async () => {
	({ admin, alice, bob, mod } = await setUpCast());
}, 60_000);

afterAll(tearDown, 60_000);

const edit = (user: TestUser | null, id: string, content = "new text") =>
	call("PATCH", `/api/forum/comments/${id}`, user, { content });

const textOf = async (id: string) =>
	(await ForumCommentModel.findById(id).lean())?.message;

const firstReply = async (threadId: string, user: TestUser | null) =>
	(
		await getJson<{ items: ForumComment[] }>(
			`/api/forum/threads/${threadId}/comments`,
			user
		)
	).items[0];

/** A reply of Bob in Alice's thread, old enough to show as edited. */
async function oldReply(fields: Record<string, unknown> = {}) {
	const threadId = await makeThread(alice);
	const id = await makeReply(bob, threadId, "old text");
	await ForumCommentModel.updateOne(
		{ _id: id },
		{ $set: { createdAt: new Date(Date.now() - 3_600_000) } }
	);
	await ForumThreadModel.updateOne({ _id: threadId }, { $set: fields });
	return { id, threadId };
}

describe("editing a reply", () => {
	test("its author edits it and it shows as edited, with the time", async () => {
		const { id, threadId } = await oldReply();
		expect((await firstReply(threadId, bob))?.editedAt).toBeNull();
		const res = await edit(bob, id);
		expect(res.status).toBe(200);
		const { comment } = (await res.json()) as { comment: ForumComment };
		expect(comment.html).toContain("new text");
		const shown = await firstReply(threadId, null);
		expect(shown?.html).toContain("new text");
		expect(Date.parse(shown?.editedAt ?? "")).toBeGreaterThan(
			Date.now() - 60_000
		);
	});

	test("signed out, another player and a moderator may not", async () => {
		const { id, threadId } = await oldReply();
		expect((await edit(null, id)).status).toBe(401);
		// Alice wrote the thread, not the reply.
		for (const user of [alice, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await edit(user, id);
			expect(res.status).toBe(403);
			expect(await codeOf(res)).toBe("FORBIDDEN");
			expect((await firstReply(threadId, user))?.canEdit).toBe(false);
		}
		expect(await textOf(id)).toBe("old text");
	});

	test("an admin may, and it is in the staff log", async () => {
		const { id } = await oldReply();
		expect((await edit(admin, id)).status).toBe(200);
		expect(await textOf(id)).toBe("new text");
		expect(await logged(admin, new RegExp(`edited forum comment ${id}`))).toBe(
			1
		);
	});

	test("a locked thread keeps it read-only for its author", async () => {
		const { id, threadId } = await oldReply({ locked: true });
		const res = await edit(bob, id);
		expect(res.status).toBe(403);
		expect(await codeOf(res)).toBe("THREAD_LOCKED");
		expect((await firstReply(threadId, bob))?.canEdit).toBe(false);
		expect(await textOf(id)).toBe("old text");
	});

	test("an archived thread keeps it read-only for everybody", async () => {
		const { id } = await oldReply({ archivedAt: new Date() });
		for (const user of [bob, admin]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await edit(user, id);
			expect(res.status).toBe(403);
			expect(await codeOf(res)).toBe("THREAD_ARCHIVED");
		}
		expect(await textOf(id)).toBe("old text");
	});

	test("a banned author may not", async () => {
		const banned = await makeUser();
		const threadId = await makeThread(alice);
		const id = await makeReply(banned, threadId, "old text");
		await BanModel.create({
			permanent: true,
			reason: "Aimbot",
			steamId: banned.steamId,
		});
		const res = await edit(banned, id);
		expect(res.status).toBe(403);
		expect(await codeOf(res)).toBe("BANNED");
		expect(await textOf(id)).toBe("old text");
	});

	test("a deleted or unknown reply is not found, an empty one refused", async () => {
		const { id } = await oldReply();
		expect((await edit(bob, id, "   ")).status).toBe(400);
		await ForumCommentModel.updateOne({ _id: oid(id) }, { deleted: 1 });
		expect((await edit(bob, id)).status).toBe(404);
		expect((await edit(bob, newId())).status).toBe(404);
	});

	test("a name in an added quote is not told, one in the new words is", async () => {
		const { id, threadId } = await oldReply();
		const mentions = () =>
			NotificationModel.countDocuments({
				"payload.threadId": threadId,
				recipientId: oid(alice.id),
				type: "forum.mention",
			});
		const quote = `> @${alice.steamId} look\n\nI agree`;
		expect((await edit(bob, id, quote)).status).toBe(200);
		expect(await mentions()).toBe(0);
		const named = `${quote}, @${alice.steamId} is right`;
		expect((await edit(bob, id, named)).status).toBe(200);
		expect(await mentions()).toBe(1);
	});
});

describe("a text over the limit is refused, never cut", () => {
	const reply = (threadId: string, content: string) =>
		call("POST", `/api/forum/threads/${threadId}/comments`, bob, { content });

	test("an edited reply keeps its old text", async () => {
		const { id } = await oldReply();
		const res = await edit(bob, id, "a".repeat(10_001));
		expect(res.status).toBe(400);
		expect(await codeOf(res)).toBe("VALIDATION_ERROR");
		expect(await textOf(id)).toBe("old text");
		const most = "a".repeat(10_000);
		expect((await edit(bob, id, most)).status).toBe(200);
		expect(await textOf(id)).toBe(most);
	});

	test("a new reply and a new thread", async () => {
		const threadId = await makeThread(alice);
		expect((await reply(threadId, "a".repeat(10_001))).status).toBe(400);
		// The spaces around it are not part of it.
		expect((await reply(threadId, `${"a".repeat(10_000)}\n`)).status).toBe(201);
		const thread = await call("POST", "/api/forum/threads", bob, {
			message: "a".repeat(30_001),
			title: "A long one",
		});
		expect(thread.status).toBe(400);
	});
});
