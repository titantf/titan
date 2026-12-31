// Permission checks of forum thread edit / moderation / delete over HTTP:
// author (or admin) edits, lock/pin reserved to admins (unchanged values allowed),
// soft delete by author (1) or staff (2), and the admin-only moderation route.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	FORUM_DELETED,
	ForumCategoryModel,
	ForumTagModel,
	ForumThreadModel,
	mongoose,
	NotificationModel,
	ProfileModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
	id: string;
}

let n = 0;
async function makeUser(role = "user"): Promise<TestUser> {
	n += 1;
	const steamId = `765611980000${String(40_000 + n)}`;
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `${role}-${n}`,
			role,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({ name: `${role}-${n}`, steamId, userId: user.id });
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
	};
}

const call = (method: string, path: string, user: TestUser, body?: unknown) =>
	app.request(`/api/forum${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers: {
			cookie: user.cookie,
			origin: ORIGIN,
			...(body === undefined ? {} : { "content-type": "application/json" }),
			...(method === "GET" ? {} : { "idempotency-key": randomUUID() }),
		},
		method,
	});

const codeOf = async (res: Response) =>
	((await res.json()) as { error?: { code?: string } }).error?.code;

const threadOf = (id: string) => ForumThreadModel.findById(id).lean();

/** A thread by `author` (default: a fresh user; creation is rate limited). */
async function makeThread(author?: TestUser) {
	const user = author ?? (await makeUser());
	const res = await app.request("/api/forum/threads", {
		body: JSON.stringify({ message: "hello", tagIds: [], title: "thread" }),
		headers: {
			"content-type": "application/json",
			cookie: user.cookie,
			"idempotency-key": randomUUID(),
			origin: ORIGIN,
		},
		method: "POST",
	});
	expect(res.status).toBe(201);
	return { author: user, id: ((await res.json()) as { id: string }).id };
}

const edit = (fields: Record<string, unknown> = {}) => ({
	message: "edited body",
	tagIds: [],
	title: "edited",
	...fields,
});

let admin: TestUser;
let mod: TestUser;
let tags: string[];

beforeAll(async () => {
	await resetTestDatabase();
	[admin, mod] = await Promise.all([makeUser("admin"), makeUser("mod")]);
	const cats = await ForumCategoryModel.insertMany([
		{ name: "Tag A" },
		{ name: "Tag B" },
	]);
	tags = cats.map((c) => String(c._id));
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("PATCH /threads/:id (edit)", () => {
	test("a non-author player or mod cannot edit → 403; an admin can (#1172)", async () => {
		const { id } = await makeThread();
		const stranger = await makeUser();
		for (const user of [stranger, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential calls
			const res = await call("PATCH", `/threads/${id}`, user, edit());
			expect(res.status).toBe(403);
		}
		expect((await threadOf(id))?.title).toBe("thread");
		const res = await call("PATCH", `/threads/${id}`, admin, edit());
		expect(res.status).toBe(200);
		expect((await threadOf(id))?.title).toBe("edited");
	});

	test("an author may resend unchanged lock/pin but not change them; tags are replaced", async () => {
		const { author, id } = await makeThread();
		const ok = await call(
			"PATCH",
			`/threads/${id}`,
			author,
			edit({ locked: false, pinned: false, tagIds: [tags[0]] })
		);
		expect(ok.status).toBe(200);
		expect((await threadOf(id))?.title).toBe("edited");

		for (const change of [{ locked: true }, { pinned: true }]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential calls
			const res = await call("PATCH", `/threads/${id}`, author, edit(change));
			expect(res.status).toBe(403);
		}
		const doc = await threadOf(id);
		expect(doc?.locked).toBe(false);
		expect(doc?.pinned).toBe(false);

		const retag = await call(
			"PATCH",
			`/threads/${id}`,
			author,
			edit({ tagIds: [tags[1]] })
		);
		expect(retag.status).toBe(200);
		const rows = await ForumTagModel.find({ threadId: id }).lean();
		expect(rows.map((r) => String(r.categoryId))).toEqual([String(tags[1])]);
		expect((await threadOf(id))?.tagIds?.map(String)).toEqual([
			String(tags[1]),
		]);
	});

	test("an edit without categories keeps those staff set (#6141)", async () => {
		const { author, id } = await makeThread();
		const path = `/threads/${id}`;
		const tagged = edit({ tagIds: [tags[0]] });
		const first = await call("PATCH", path, author, tagged);
		expect(first.status).toBe(200);
		// Staff move it while the author's edit form is open.
		const move = await call("PATCH", `/staff${path}`, admin, {
			tagIds: [tags[1]],
		});
		expect(move.status).toBe(200);
		const textOnly = { message: "edited body", title: "typo fixed" };
		expect((await call("PATCH", path, author, textOnly)).status).toBe(200);

		const doc = await threadOf(id);
		expect(doc?.title).toBe("typo fixed");
		expect(doc?.tagIds?.map(String)).toEqual([String(tags[1])]);
		const rows = await ForumTagModel.find({ threadId: id }).lean();
		expect(rows.map((r) => String(r.categoryId))).toEqual([String(tags[1])]);
	});

	test("an admin editing their own thread applies lock/pin", async () => {
		const { id } = await makeThread(admin);
		const res = await call(
			"PATCH",
			`/threads/${id}`,
			admin,
			edit({ locked: true, pinned: true })
		);
		expect(res.status).toBe(200);
		const doc = await threadOf(id);
		expect(doc?.locked).toBe(true);
		expect(doc?.pinned).toBe(true);
	});

	test("only an admin edits a locked thread (#4219)", async () => {
		const { author, id } = await makeThread();
		const canEdit = async (user: TestUser) => {
			const res = await call("GET", `/threads/${id}`, user);
			return ((await res.json()) as { viewer: { canEdit: boolean } }).viewer
				.canEdit;
		};
		expect(await canEdit(author)).toBe(true);
		const lock = await call("PATCH", `/threads/${id}/moderation`, admin, {
			locked: true,
		});
		expect(lock.status).toBe(200);

		expect(await canEdit(author)).toBe(false);
		const refused = await call("PATCH", `/threads/${id}`, author, edit());
		expect(refused.status).toBe(403);
		expect(await codeOf(refused)).toBe("THREAD_LOCKED");
		expect((await threadOf(id))?.title).toBe("thread");

		expect(await canEdit(admin)).toBe(true);
		const byAdmin = await call("PATCH", `/threads/${id}`, admin, edit());
		expect(byAdmin.status).toBe(200);
		expect((await threadOf(id))?.title).toBe("edited");
	});

	test("editing a deleted thread → 404", async () => {
		const { author, id } = await makeThread();
		expect((await call("DELETE", `/threads/${id}`, author)).status).toBe(200);
		const res = await call("PATCH", `/threads/${id}`, author, edit());
		expect(res.status).toBe(404);
		expect((await threadOf(id))?.title).toBe("thread");
	});
});

describe("PATCH /threads/:id/moderation", () => {
	test("users and mods → 403; an admin locks and pins someone else's thread", async () => {
		const { author, id } = await makeThread();
		for (const user of [author, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential calls
			const res = await call("PATCH", `/threads/${id}/moderation`, user, {
				locked: true,
			});
			expect(res.status).toBe(403);
		}
		expect((await threadOf(id))?.locked).toBe(false);
		const res = await call("PATCH", `/threads/${id}/moderation`, admin, {
			locked: true,
			pinned: true,
		});
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ locked: true, pinned: true });
		const unpin = await call("PATCH", `/threads/${id}/moderation`, admin, {
			pinned: false,
		});
		expect(await unpin.json()).toEqual({ locked: true, pinned: false });
	});
});

describe("GET /threads/pinned", () => {
	test("a category lists its own pinned threads (#6142)", async () => {
		const { id } = await makeThread();
		const fields = edit({ pinned: true, tagIds: [tags[0]] });
		const pin = await call("PATCH", `/threads/${id}`, admin, fields);
		expect(pin.status).toBe(200);
		const pinnedIn = async (query: string) => {
			const res = await call("GET", `/threads/pinned${query}`, admin);
			expect(res.status).toBe(200);
			const { items } = (await res.json()) as { items: { id: string }[] };
			return items.map((t) => t.id);
		};
		expect(await pinnedIn(`?category=${tags[0]}`)).toEqual([id]);
		expect(await pinnedIn(`?category=${tags[1]}`)).toEqual([]);
		expect(await pinnedIn("")).toContain(id);
	});
});

describe("DELETE /threads/:id", () => {
	test("author → deleted=1; deleting again → 404", async () => {
		const { author, id } = await makeThread();
		const res = await call("DELETE", `/threads/${id}`, author);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ deleted: FORUM_DELETED.author });
		expect((await threadOf(id))?.deleted).toBe(FORUM_DELETED.author);
		const again = await call("DELETE", `/threads/${id}`, author);
		expect(again.status).toBe(404);
	});

	test("a mod deleting someone else's thread → deleted=2; a plain user → 403", async () => {
		const { id } = await makeThread();
		const stranger = await makeUser();
		const denied = await call("DELETE", `/threads/${id}`, stranger);
		expect(denied.status).toBe(403);
		expect(await codeOf(denied)).toBe("FORBIDDEN");
		expect((await threadOf(id))?.deleted).toBe(FORUM_DELETED.none);
		const res = await call("DELETE", `/threads/${id}`, mod);
		expect(res.status).toBe(200);
		expect((await threadOf(id))?.deleted).toBe(FORUM_DELETED.admin);
		// Already deleted: a second delete finds nothing.
		expect((await call("DELETE", `/threads/${id}`, mod)).status).toBe(404);
	});

	test("the author hears that staff removed their thread or reply (#4229)", async () => {
		const told = async (user: TestUser) => {
			const rows = await NotificationModel.find({
				recipientId: user.id,
				type: "forum.removed",
			}).lean();
			return rows.map(({ message, payload }) => [message, payload?.href]);
		};
		const { author, id } = await makeThread();
		const replier = await makeUser();
		const reply = async (user: TestUser) => {
			const res = await call("POST", `/threads/${id}/comments`, user, {
				content: "spam",
			});
			expect(res.status).toBe(201);
			return ((await res.json()) as { comment: { id: string } }).comment.id;
		};
		const removed = await reply(replier);
		const own = await reply(author);
		expect((await call("DELETE", `/comments/${own}`, author)).status).toBe(200);
		expect(await told(author)).toEqual([]);

		expect((await call("DELETE", `/comments/${removed}`, mod)).status).toBe(
			200
		);
		expect(await told(replier)).toEqual([
			[
				'Your reply in "thread" was removed by a moderator.',
				`/forum/thread/${id}#comment-${removed}`,
			],
		]);

		expect((await call("DELETE", `/threads/${id}`, mod)).status).toBe(200);
		expect(await told(author)).toEqual([
			[
				'Your thread "thread" was removed by a moderator.',
				`/forum/thread/${id}`,
			],
		]);
	});
});
