// PUT /api/forum/threads/:id/answer over HTTP (#1238): who may mark the
// answer, where it shows, and when it goes away by itself.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ThreadDetail, ThreadFeedPage } from "@hype/contracts/forum";

import {
	makeReply,
	makeThread,
	threadOf,
} from "../../testing/staff-content-fixtures";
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

const { BanModel, BlockModel, ForumCommentModel, ForumThreadModel } = db;

let alice: TestUser;
let bob: TestUser;
let mod: TestUser;

beforeAll(async () => {
	({ alice, bob, mod } = await setUpCast());
}, 60_000);

afterAll(tearDown, 60_000);

const mark = (
	user: TestUser | null,
	threadId: string,
	commentId: string | null
) => call("PUT", `/api/forum/threads/${threadId}/answer`, user, { commentId });

const detail = (threadId: string, user: TestUser | null = null) =>
	getJson<ThreadDetail>(`/api/forum/threads/${threadId}`, user);

const solvedIds = async () =>
	(
		await getJson<ThreadFeedPage>("/api/forum/threads?feed=solved", null)
	).items.map((t) => t.id);

/** Alice's thread with a reply by Bob. */
async function asked() {
	const threadId = await makeThread(alice);
	return { replyId: await makeReply(bob, threadId, "the fix"), threadId };
}

/** A reply under `parentId`. */
async function nested(threadId: string, parentId: string) {
	const reply = await ForumCommentModel.create({
		authorId: oid(bob.id),
		message: "nested fix",
		parentId: oid(parentId),
		steamId: bob.steamId,
		threadId: oid(threadId),
	});
	return String(reply._id);
}

const remove = (user: TestUser, id: string) =>
	call("DELETE", `/api/forum/comments/${id}`, user);

describe("marking the answer", () => {
	test("the thread's author marks one, changes it and takes it back", async () => {
		const { replyId, threadId } = await asked();
		expect((await detail(threadId)).answer).toBeNull();
		expect((await detail(threadId)).thread.solved).toBe(false);

		expect((await mark(alice, threadId, replyId)).status).toBe(200);
		const solved = await detail(threadId);
		expect(solved.answer?.id).toBe(replyId);
		expect(solved.answer?.html).toContain("the fix");
		expect(solved.thread.solved).toBe(true);
		expect(await solvedIds()).toContain(threadId);

		const other = await nested(threadId, replyId);
		expect((await mark(alice, threadId, other)).status).toBe(200);
		expect((await detail(threadId)).answer?.id).toBe(other);

		expect((await mark(alice, threadId, null)).status).toBe(200);
		expect((await detail(threadId)).answer).toBeNull();
		expect(await solvedIds()).not.toContain(threadId);
		expect(await threadOf(threadId)).not.toHaveProperty("answeredAt");
	});

	test("signed out and other players may not, not even the reply's author", async () => {
		const { replyId, threadId } = await asked();
		expect((await mark(null, threadId, replyId)).status).toBe(401);
		const res = await mark(bob, threadId, replyId);
		expect(res.status).toBe(403);
		expect(await codeOf(res)).toBe("FORBIDDEN");
		expect((await detail(threadId, bob)).viewer.canAnswer).toBe(false);
		expect((await detail(threadId, alice)).viewer.canAnswer).toBe(true);
		expect((await detail(threadId)).answer).toBeNull();
	});

	test("a moderator may, and it is in the staff log", async () => {
		const { replyId, threadId } = await asked();
		expect((await mark(mod, threadId, replyId)).status).toBe(200);
		expect((await detail(threadId)).answer?.id).toBe(replyId);
		expect(
			await logged(mod, new RegExp(`marked forum comment ${replyId}`))
		).toBe(1);
	});

	test("a locked thread: staff only; an archived one: nobody", async () => {
		const { replyId, threadId } = await asked();
		await ForumThreadModel.updateOne({ _id: threadId }, { locked: true });
		const locked = await mark(alice, threadId, replyId);
		expect(locked.status).toBe(403);
		expect(await codeOf(locked)).toBe("THREAD_LOCKED");
		expect((await mark(mod, threadId, replyId)).status).toBe(200);

		await ForumThreadModel.updateOne(
			{ _id: threadId },
			{ archivedAt: new Date() }
		);
		const archived = await mark(mod, threadId, null);
		expect(archived.status).toBe(403);
		expect(await codeOf(archived)).toBe("THREAD_ARCHIVED");
		// Still solved, and still listed.
		expect((await detail(threadId)).answer?.id).toBe(replyId);
		expect(await solvedIds()).toContain(threadId);
	});

	test("a banned author may not", async () => {
		const banned = await makeUser();
		const threadId = await makeThread(banned);
		const replyId = await makeReply(bob, threadId);
		await BanModel.create({
			permanent: true,
			reason: "Aimbot",
			steamId: banned.steamId,
		});
		const res = await mark(banned, threadId, replyId);
		expect(res.status).toBe(403);
		expect(await codeOf(res)).toBe("BANNED");
	});

	test("only a reply of this thread that shows", async () => {
		const { replyId, threadId } = await asked();
		const elsewhere = await asked();
		const under = await nested(threadId, replyId);
		expect((await mark(alice, threadId, elsewhere.replyId)).status).toBe(404);
		expect((await mark(alice, threadId, newId())).status).toBe(404);
		await ForumCommentModel.updateOne({ _id: replyId }, { deleted: 1 });
		expect((await mark(alice, threadId, replyId)).status).toBe(404);
		expect((await mark(alice, threadId, under)).status).toBe(404);
	});
});

describe("an answer that goes away", () => {
	test("deleting it leaves the thread unsolved", async () => {
		const { replyId, threadId } = await asked();
		await mark(alice, threadId, replyId);
		expect((await remove(bob, replyId)).status).toBe(200);
		expect((await detail(threadId)).thread.solved).toBe(false);
	});

	test("so does deleting the comment it is under, not another one", async () => {
		const { replyId, threadId } = await asked();
		const other = await makeReply(bob, threadId);
		const answer = await nested(threadId, replyId);
		await mark(alice, threadId, answer);
		expect((await remove(bob, other)).status).toBe(200);
		expect((await detail(threadId)).answer?.id).toBe(answer);
		expect((await remove(bob, replyId)).status).toBe(200);
		expect((await detail(threadId)).answer).toBeNull();
		expect((await detail(threadId)).thread.solved).toBe(false);
	});

	test("who blocked its author does not see it", async () => {
		const { replyId, threadId } = await asked();
		await mark(alice, threadId, replyId);
		const viewer = await makeUser();
		await BlockModel.create({
			blockedId: oid(bob.id),
			blockerId: oid(viewer.id),
		});
		expect((await detail(threadId, viewer)).answer).toBeNull();
		expect((await detail(threadId)).answer?.id).toBe(replyId);
	});
});
