// Staff console forum manager over HTTP (/api/forum/staff): role matrix,
// remove and restore of threads and replies read back through the public
// routes, the thread's reply count, the equal-or-higher-role rule and the
// staff log rows. Lock, pin, categories and the lists are in
// ./staff-forum-manage.test.ts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	act,
	FORUM_STAFF as BASE,
	makeReply,
	makeThread,
	patchThread as patch,
	THREAD_BODY,
	type ThreadPage,
	type ThreadRow,
	threadOf,
} from "../../testing/staff-content-fixtures";
import {
	call,
	codeOf,
	db,
	getJson,
	logged,
	newId,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-content-harness";

const { FORUM_DELETED, ForumCategoryModel } = db;

let alice: TestUser;
let bob: TestUser;
let mod: TestUser;
let mod2: TestUser;
let admin: TestUser;
let root: TestUser;
let tags: string[];

beforeAll(async () => {
	({ admin, alice, bob, mod, mod2, root } = await setUpCast());
	const cats = await ForumCategoryModel.insertMany([
		{ name: "Help", priority: 0 },
		{ name: "Trading", priority: 1 },
	]);
	tags = cats.map((c) => String(c._id));
}, 60_000);

afterAll(tearDown, 60_000);

interface PublicThread {
	thread: { deleted: number; message: string; tags: unknown[]; title: string };
}
interface Ids {
	items: { id: string }[];
}

const inFeed = async (threadId: string) =>
	(await getJson<Ids>("/api/forum/threads?feed=new", bob)).items.some(
		(t) => t.id === threadId
	);

describe("role matrix", () => {
	test("reads: signed out 401, player 403, mod, admin and root 200", async () => {
		const threadId = await makeThread(alice);
		const paths = [
			"/threads",
			`/threads/${threadId}`,
			"/replies",
			"/categories",
		];
		const statuses = (path: string) =>
			Promise.all(
				[null, alice, mod, admin, root].map(
					async (user) => (await call("GET", `${BASE}${path}`, user)).status
				)
			);
		for (const path of paths) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential calls
			expect(await statuses(path)).toEqual([401, 403, 200, 200, 200]);
		}
	});

	test("thread and reply actions: player 403 and nothing changes; each staff role may", async () => {
		const threadId = await makeThread(alice);
		const replyId = await makeReply(alice, threadId);
		expect((await act(bob, "threads", threadId, "remove")).status).toBe(403);
		expect((await act(bob, "threads", threadId, "restore")).status).toBe(403);
		expect((await act(bob, "replies", replyId, "remove")).status).toBe(403);
		expect((await act(bob, "replies", replyId, "restore")).status).toBe(403);
		expect((await patch(bob, threadId, { locked: true })).status).toBe(403);
		expect((await act(null, "threads", threadId, "remove")).status).toBe(401);
		const untouched = await threadOf(threadId);
		expect(untouched?.deleted).toBe(FORUM_DELETED.none);
		expect(untouched?.locked).toBe(false);
		expect(untouched?.commentCount).toBe(1);

		const everyAction = async (staff: TestUser) => {
			const id = await makeThread(alice);
			const reply = await makeReply(alice, id);
			expect((await patch(staff, id, { pinned: true })).status).toBe(200);
			expect((await act(staff, "replies", reply, "remove")).status).toBe(200);
			expect((await act(staff, "replies", reply, "restore")).status).toBe(200);
			expect((await act(staff, "threads", id, "remove")).status).toBe(200);
			expect((await act(staff, "threads", id, "restore")).status).toBe(200);
			expect((await threadOf(id))?.deleted).toBe(FORUM_DELETED.none);
		};
		for (const staff of [mod, admin, root]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential calls
			await everyAction(staff);
		}
	});

	test("reordering categories: player and moderator 403, admin and root 200", async () => {
		const path = `${BASE}/categories/reorder`;
		const statuses = await Promise.all(
			[alice, mod].map(
				async (user) => (await call("POST", path, user, { ids: tags })).status
			)
		);
		expect(statuses).toEqual([403, 403]);
		expect((await call("POST", path, admin, { ids: tags })).status).toBe(200);
		expect((await call("POST", path, root, { ids: tags })).status).toBe(200);
	});

	test("validation: bad id, too short reason, empty patch, unknown ids", async () => {
		const threadId = await makeThread(alice);
		expect((await act(mod, "threads", "nope", "remove")).status).toBe(400);
		const short = await act(mod, "threads", threadId, "remove", "x");
		expect(short.status).toBe(400);
		expect((await patch(mod, threadId, {})).status).toBe(400);
		const badState = await call("GET", `${BASE}/threads?state=nope`, mod);
		expect(badState.status).toBe(400);
		expect((await threadOf(threadId))?.deleted).toBe(FORUM_DELETED.none);

		const missing = newId();
		const gone = await act(mod, "threads", missing, "remove");
		expect(gone.status).toBe(404);
		expect(await codeOf(gone)).toBe("THREAD_NOT_FOUND");
		const noReply = await act(mod, "replies", missing, "remove");
		expect(noReply.status).toBe(404);
		const noDetail = await call("GET", `${BASE}/threads/${missing}`, mod);
		expect(noDetail.status).toBe(404);
	});
});

describe("threads: remove and restore", () => {
	test("hidden on the site, readable by staff, restored, both logged", async () => {
		const threadId = await makeThread(alice, { title: "Selling hats" });
		expect(await inFeed(threadId)).toBe(true);
		const res = await act(mod, "threads", threadId, "remove", "scam offer");
		expect(res.status).toBe(200);
		expect((await res.json()) as ThreadRow).toMatchObject({
			id: threadId,
			removalReason: "scam offer",
			removedBy: { id: mod.id },
			state: "removedByStaff",
		});
		const doc = await threadOf(threadId);
		expect(doc?.deleted).toBe(FORUM_DELETED.admin);
		expect(String(doc?.deletedById)).toBe(mod.id);
		expect(doc?.deletedReason).toBe("scam offer");
		expect(doc?.deletedAt).toBeInstanceOf(Date);

		// Public: the text, the title and the tags are hidden (#4474) and the
		// feed does not list the thread.
		const publicPath = `/api/forum/threads/${threadId}`;
		const hidden = await getJson<PublicThread>(publicPath, alice);
		expect(hidden.thread).toMatchObject({
			deleted: 2,
			message: "",
			tags: [],
			title: "",
		});
		expect(await inFeed(threadId)).toBe(false);

		// Staff still read the whole thread.
		const detail = await getJson<ThreadRow & { message: string }>(
			`${BASE}/threads/${threadId}`,
			mod
		);
		expect(detail).toMatchObject({
			message: THREAD_BODY,
			state: "removedByStaff",
			title: "Selling hats",
		});
		const removedLog = new RegExp(
			`removed forum thread ${threadId} by "${alice.steamId}".*reason: scam offer`
		);
		expect(await logged(mod, removedLog)).toBe(1);

		const again = await act(admin, "threads", threadId, "remove");
		expect(again.status).toBe(409);
		expect(await codeOf(again)).toBe("ALREADY_REMOVED");
		const removedPatch = await patch(mod, threadId, { locked: true });
		expect(removedPatch.status).toBe(409);
		expect(await codeOf(removedPatch)).toBe("THREAD_REMOVED");

		const back = await act(mod, "threads", threadId, "restore", "it was fine");
		expect(back.status).toBe(200);
		expect((await back.json()) as ThreadRow).toMatchObject({
			removalReason: null,
			removedBy: null,
			state: "visible",
		});
		const shown = await getJson<PublicThread>(publicPath, alice);
		expect(shown.thread).toMatchObject({
			deleted: 0,
			message: THREAD_BODY,
			title: "Selling hats",
		});
		expect(await inFeed(threadId)).toBe(true);
		const restoredLog = new RegExp(
			`restored forum thread ${threadId}.*reason: it was fine`
		);
		expect(await logged(mod, restoredLog)).toBe(1);
		const notRemoved = await act(mod, "threads", threadId, "restore");
		expect(notRemoved.status).toBe(409);
		expect(await codeOf(notRemoved)).toBe("NOT_REMOVED");
	});

	test("a thread or reply its author deleted is not restorable by staff", async () => {
		const threadId = await makeThread(alice);
		const replyId = await makeReply(bob, threadId);
		const ownReply = await call(
			"DELETE",
			`/api/forum/comments/${replyId}`,
			bob
		);
		expect(await ownReply.json()).toEqual({ deleted: FORUM_DELETED.author });
		const own = await call("DELETE", `/api/forum/threads/${threadId}`, alice);
		expect(await own.json()).toEqual({ deleted: FORUM_DELETED.author });

		const refused = async (staff: TestUser) => {
			const thread = await act(staff, "threads", threadId, "restore");
			expect(thread.status).toBe(409);
			expect(await codeOf(thread)).toBe("REMOVED_BY_AUTHOR");
			const reply = await act(staff, "replies", replyId, "restore");
			expect(reply.status).toBe(409);
			expect(await codeOf(reply)).toBe("REMOVED_BY_AUTHOR");
		};
		await refused(mod);
		await refused(root);
		expect((await threadOf(threadId))?.deleted).toBe(FORUM_DELETED.author);
		const removed = await getJson<ThreadPage>(
			`${BASE}/threads?state=removed&author=${alice.id}&limit=100`,
			mod
		);
		expect(removed.items.find((t) => t.id === threadId)).toMatchObject({
			removedBy: { id: alice.id },
			state: "removedByAuthor",
		});
	});

	test("a staff delete on the site is logged without a reason and is restorable", async () => {
		const threadId = await makeThread(alice);
		const res = await call("DELETE", `/api/forum/threads/${threadId}`, mod2);
		expect(await res.json()).toEqual({ deleted: FORUM_DELETED.admin });
		const log = new RegExp(`deleted forum thread ${threadId}`);
		expect(await logged(mod2, log)).toBe(1);
		expect((await act(mod, "threads", threadId, "restore")).status).toBe(200);
		expect((await threadOf(threadId))?.deleted).toBe(FORUM_DELETED.none);
	});
});

describe("replies: remove and restore keep the thread's count right", () => {
	test("a removed reply leaves the count and the public list, and comes back", async () => {
		const threadId = await makeThread(alice);
		const replyId = await makeReply(bob, threadId, "you are all wrong");
		const count = async () => (await threadOf(threadId))?.commentCount;
		const publicIds = async () =>
			(
				await getJson<Ids>(`/api/forum/threads/${threadId}/comments`, alice)
			).items.map((c) => c.id);
		expect(await count()).toBe(1);
		expect(await publicIds()).toEqual([replyId]);

		const res = await act(mod, "replies", replyId, "remove", "insult");
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			id: replyId,
			removalReason: "insult",
			removedBy: { id: mod.id },
			state: "removedByStaff",
			thread: { id: threadId },
		});
		expect(await count()).toBe(0);
		expect(await publicIds()).toEqual([]);
		const removedLog = new RegExp(
			`removed forum comment ${replyId} .*in thread ${threadId}.*reason: insult`
		);
		expect(await logged(mod, removedLog)).toBe(1);
		const again = await act(mod, "replies", replyId, "remove");
		expect(again.status).toBe(409);
		expect(await codeOf(again)).toBe("ALREADY_REMOVED");

		expect((await act(mod, "replies", replyId, "restore")).status).toBe(200);
		expect(await count()).toBe(1);
		expect(await publicIds()).toEqual([replyId]);
		const restoredLog = new RegExp(`restored forum comment ${replyId}`);
		expect(await logged(mod, restoredLog)).toBe(1);
	});

	test("a removed reply takes the replies under it off the count, and brings them back", async () => {
		const threadId = await makeThread(alice);
		const top = await makeReply(bob, threadId);
		const answer = { content: "I agree", replyTo: top };
		const path = `/api/forum/threads/${threadId}/comments`;
		expect((await call("POST", path, alice, answer)).ok).toBe(true);
		const count = async () => (await threadOf(threadId))?.commentCount;
		expect(await count()).toBe(2);
		expect((await act(mod, "replies", top, "remove")).status).toBe(200);
		expect(await count()).toBe(0);
		expect((await act(mod, "replies", top, "restore")).status).toBe(200);
		expect(await count()).toBe(2);
	});
});

describe("roles: nobody acts on equal or higher, or on their own content", () => {
	test("remove: equal or higher role 403, own thread 400, lower role and root pass", async () => {
		const denied: [TestUser, TestUser][] = [
			[mod, mod2],
			[mod, admin],
			[admin, root],
		];
		const refuse = async (actor: TestUser, author: TestUser) => {
			const id = await makeThread(author);
			const reply = await makeReply(author, id);
			const res = await act(actor, "threads", id, "remove");
			expect(res.status).toBe(403);
			expect(await codeOf(res)).toBe("FORBIDDEN");
			expect((await act(actor, "replies", reply, "remove")).status).toBe(403);
			const doc = await threadOf(id);
			expect(doc?.deleted).toBe(FORUM_DELETED.none);
			expect(doc?.commentCount).toBe(1);
		};
		for (const [actor, author] of denied) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential calls
			await refuse(actor, author);
		}
		const own = await makeThread(mod);
		const self = await act(mod, "threads", own, "remove");
		expect(self.status).toBe(400);
		expect(await codeOf(self)).toBe("CANNOT_MODIFY_SELF");

		const modThread = await makeThread(mod);
		expect((await act(admin, "threads", modThread, "remove")).status).toBe(200);
		const adminThread = await makeThread(admin);
		expect((await act(root, "threads", adminThread, "remove")).status).toBe(
			200
		);
	});

	test("restore: not your own thread, and not a removal made by a higher role", async () => {
		const modThread = await makeThread(mod);
		expect((await act(admin, "threads", modThread, "remove")).status).toBe(200);
		const self = await act(mod, "threads", modThread, "restore");
		expect(self.status).toBe(400);
		expect(await codeOf(self)).toBe("CANNOT_MODIFY_SELF");

		const byAdmin = await makeThread(alice);
		expect((await act(admin, "threads", byAdmin, "remove")).status).toBe(200);
		const lower = await act(mod, "threads", byAdmin, "restore");
		expect(lower.status).toBe(403);
		expect(await codeOf(lower)).toBe("FORBIDDEN");
		expect((await threadOf(byAdmin))?.deleted).toBe(FORUM_DELETED.admin);
		expect((await act(root, "threads", byAdmin, "restore")).status).toBe(200);

		const byMod = await makeThread(alice);
		expect((await act(mod, "threads", byMod, "remove")).status).toBe(200);
		expect((await act(mod2, "threads", byMod, "restore")).status).toBe(200);
		expect((await threadOf(byMod))?.deleted).toBe(FORUM_DELETED.none);
	});
});
