// What a deleted forum reply leaves behind, over HTTP: the thread's last
// activity, and answers to what was under it.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	act,
	makeThread,
	threadOf,
} from "../../testing/staff-content-fixtures";
import {
	call,
	codeOf,
	db,
	makeUser,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-content-harness";

const { ForumCommentModel } = db;

let alice: TestUser;
let bob: TestUser;
let mod: TestUser;

beforeAll(async () => {
	({ mod } = await setUpCast());
}, 60_000);

// New ones for each test: replies are rate limited per player.
beforeEach(async () => {
	[alice, bob] = await Promise.all([makeUser(), makeUser()]);
});

afterAll(tearDown, 60_000);

const post = (user: TestUser, threadId: string, replyTo?: string) =>
	call("POST", `/api/forum/threads/${threadId}/comments`, user, {
		content: "a reply",
		replyTo,
	});

/** Posts a reply; returns its id. */
async function reply(user: TestUser, threadId: string, replyTo?: string) {
	const res = await post(user, threadId, replyTo);
	expect(res.status).toBe(201);
	return ((await res.json()) as { comment: { id: string } }).comment.id;
}

const remove = async (user: TestUser, id: string) =>
	expect((await call("DELETE", `/api/forum/comments/${id}`, user)).status).toBe(
		200
	);

const lastActivity = async (threadId: string) =>
	(await threadOf(threadId))?.lastActivityAt;

const writtenAt = async (id: string) =>
	(await ForumCommentModel.findById(id).lean())?.createdAt;

describe("the thread's last activity", () => {
	test("goes back to the newest reply left, then to the thread itself", async () => {
		const threadId = await makeThread(alice);
		const first = await reply(bob, threadId);
		const under = await reply(alice, threadId, first);
		const last = await reply(bob, threadId);
		expect(await lastActivity(threadId)).toEqual(await writtenAt(last));

		await remove(bob, last);
		expect(await lastActivity(threadId)).toEqual(await writtenAt(under));
		await remove(alice, under);
		expect(await lastActivity(threadId)).toEqual(await writtenAt(first));
		await remove(bob, first);
		expect(await lastActivity(threadId)).toEqual(
			(await threadOf(threadId))?.createdAt
		);
	});

	test("follows a removal by staff and its restore", async () => {
		const threadId = await makeThread(alice);
		const first = await reply(bob, threadId);
		const last = await reply(bob, threadId);
		expect((await act(mod, "replies", last, "remove")).status).toBe(200);
		expect(await lastActivity(threadId)).toEqual(await writtenAt(first));
		expect((await act(mod, "replies", last, "restore")).status).toBe(200);
		expect(await lastActivity(threadId)).toEqual(await writtenAt(last));
	});

	test("leaves out the answers under a deleted comment", async () => {
		const threadId = await makeThread(alice);
		const first = await reply(bob, threadId);
		const top = await reply(bob, threadId);
		const under = await reply(alice, threadId, top);
		expect((await act(mod, "replies", top, "remove")).status).toBe(200);
		expect(await lastActivity(threadId)).toEqual(await writtenAt(first));
		// The answers show again with the comment.
		expect((await act(mod, "replies", top, "restore")).status).toBe(200);
		expect(await lastActivity(threadId)).toEqual(await writtenAt(under));
	});
});

describe("the commenters of a thread", () => {
	const commenters = async (threadId: string) => {
		const res = await call("GET", `/api/forum/threads/${threadId}`, alice);
		expect(res.status).toBe(200);
		const { stats } = (await res.json()) as {
			stats: { comments: number; users: number };
		};
		return stats;
	};

	test("leave out who only answered under a deleted comment", async () => {
		const threadId = await makeThread(alice);
		const top = await reply(bob, threadId);
		await reply(alice, threadId, top);
		expect(await commenters(threadId)).toMatchObject({ comments: 2, users: 2 });
		await remove(bob, top);
		expect(await commenters(threadId)).toMatchObject({ comments: 0, users: 0 });
	});
});

describe("answers under a deleted comment", () => {
	test("are refused: nobody would see them", async () => {
		const threadId = await makeThread(alice);
		const top = await reply(bob, threadId);
		const under = await reply(alice, threadId, top);
		await reply(bob, threadId, under);
		await remove(bob, top);
		const res = await post(bob, threadId, under);
		expect(res.status).toBe(400);
		expect(await codeOf(res)).toBe("INVALID_REPLY");
	});
});
