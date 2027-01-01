// Staff console forum manager over HTTP, second part: lock, pin and
// categories of a thread by a moderator (PATCH /api/forum/staff/threads/:id),
// the thread and reply lists (filters, search, counts), the category list
// with thread counts, the saved order and the staff log rows of category edits.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	act,
	FORUM_STAFF as BASE,
	makeReply,
	makeThread,
	patchThread as patch,
	type ReplyPage,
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
	makeUser,
	newId,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-content-harness";

const CATEGORIES_PATH_RE = /\/api\/forum\/categories/;
const REORDER_LOG_RE = /reordered forum categories \(.* -> .*Counted.*\)/;

const {
	ForumCategoryModel,
	ForumCommentModel,
	ForumTagModel,
	ForumThreadModel,
} = db;

let alice: TestUser;
let bob: TestUser;
let mod: TestUser;
let admin: TestUser;
/** Help, Trading, Off topic, Guides. */
let tags: [string, string, string, string];

beforeAll(async () => {
	({ admin, alice, bob, mod } = await setUpCast());
	const cats = await ForumCategoryModel.insertMany([
		{ color: "ff0000", name: "Help", priority: 0 },
		{ color: "00ff00", name: "Trading", priority: 1 },
		{ color: "0000ff", name: "Off topic", priority: 2 },
		{ color: "ffff00", name: "Guides", priority: 3 },
	]);
	tags = cats.map((c) => String(c._id)) as typeof tags;
}, 60_000);

afterAll(tearDown, 60_000);

const threads = (query: string) =>
	getJson<ThreadPage>(`${BASE}/threads?${query}`, mod);
const replies = (query: string) =>
	getJson<ReplyPage>(`${BASE}/replies?${query}`, mod);
const ids = (page: { items: { id: string }[] }) => page.items.map((r) => r.id);

describe("PATCH /threads/:id: lock, pin and categories by a moderator", () => {
	test("a moderator pins and locks; the site follows; before and after are logged", async () => {
		const threadId = await makeThread(alice);
		const res = await patch(mod, threadId, { locked: true, pinned: true });
		expect(res.status).toBe(200);
		expect((await res.json()) as ThreadRow).toMatchObject({
			locked: true,
			pinned: true,
		});
		const doc = await threadOf(threadId);
		expect(doc?.locked).toBe(true);
		expect(doc?.pinned).toBe(true);
		expect(String(doc?.moderatedById)).toBe(mod.id);
		const changedLog = new RegExp(
			`updated forum thread ${threadId} .*pinned: false -> true, locked: false -> true`
		);
		expect(await logged(mod, changedLog)).toBe(1);

		const pinned = await getJson<{ items: { id: string }[] }>(
			"/api/forum/threads/pinned",
			bob
		);
		expect(ids(pinned)).toContain(threadId);
		const comment = await call(
			"POST",
			`/api/forum/threads/${threadId}/comments`,
			bob,
			{ content: "can I still reply?" }
		);
		expect(comment.status).toBe(403);
		expect(await codeOf(comment)).toBe("THREAD_LOCKED");

		const undo = await patch(mod, threadId, { locked: false, pinned: false });
		expect((await undo.json()) as ThreadRow).toMatchObject({
			locked: false,
			pinned: false,
		});
		// Sending the same values again changes nothing and says so in the log.
		expect((await patch(mod, threadId, { locked: false })).status).toBe(200);
		const sameLog = new RegExp(
			`updated forum thread ${threadId} .*\\(no change\\)`
		);
		expect(await logged(mod, sameLog)).toBe(1);
	});

	test("the old admin route still refuses a moderator and still works for an admin", async () => {
		const threadId = await makeThread(alice);
		const path = `/api/forum/threads/${threadId}/moderation`;
		const denied = await call("PATCH", path, mod, { locked: true });
		expect(denied.status).toBe(403);
		expect((await threadOf(threadId))?.locked).toBe(false);
		const ok = await call("PATCH", path, admin, { locked: true });
		expect(await ok.json()).toEqual({ locked: true, pinned: false });
	});

	test("categories are replaced, with the same limit as the thread form", async () => {
		const threadId = await makeThread(alice, { tagIds: [tags[0]] });
		const wanted = [tags[1], tags[2]];
		const res = await patch(mod, threadId, { tagIds: wanted });
		expect(res.status).toBe(200);
		const row = (await res.json()) as ThreadRow;
		expect(row.categories.map((c) => c.name)).toEqual(["Off topic", "Trading"]);
		const tagRows = await ForumTagModel.find({ threadId }).lean();
		expect(tagRows.map((r) => String(r.categoryId)).sort()).toEqual(
			[...wanted].sort()
		);
		const cached = (await threadOf(threadId))?.tagIds?.map(String).sort();
		expect(cached).toEqual([...wanted].sort());
		const log = new RegExp(
			`updated forum thread ${threadId} .*categories: Help -> Trading, Off topic`
		);
		expect(await logged(mod, log)).toBe(1);

		const tooMany = await patch(mod, threadId, { tagIds: tags });
		expect(tooMany.status).toBe(400);
		expect(await codeOf(tooMany)).toBe("TOO_MANY_TAGS");
		const unknown = await patch(mod, threadId, { tagIds: [newId()] });
		expect(unknown.status).toBe(400);
		expect(await codeOf(unknown)).toBe("INVALID_TAG");
		expect(await ForumTagModel.countDocuments({ threadId })).toBe(2);

		const none = await patch(mod, threadId, { tagIds: [] });
		expect(((await none.json()) as ThreadRow).categories).toEqual([]);
		expect(await ForumTagModel.countDocuments({ threadId })).toBe(0);
	});
});

describe("lists: filters, search and counts", () => {
	test("threads: state chips and counts, category, title search, author", async () => {
		const carol = await makeUser();
		const plain = await makeThread(carol, {
			tagIds: [tags[3]],
			title: "C++ (tips) for mappers",
		});
		const pinned = await makeThread(carol, { title: "Read this first" });
		const locked = await makeThread(carol, { title: "Old drama" });
		const removed = await makeThread(carol, { title: "c++ (tips) spam" });
		expect((await patch(mod, pinned, { pinned: true })).status).toBe(200);
		expect((await patch(mod, locked, { locked: true })).status).toBe(200);
		expect((await act(mod, "threads", removed, "remove")).status).toBe(200);

		const all = await threads(`author=${carol.steamId}`);
		expect(all.counts).toEqual({
			all: 3,
			archived: 0,
			locked: 1,
			pinned: 1,
			removed: 1,
		});
		expect(all.total).toBe(3);
		expect(ids(all).sort()).toEqual([plain, pinned, locked].sort());
		const by = `author=${carol.id}`;
		expect(ids(await threads(`${by}&state=pinned`))).toEqual([pinned]);
		expect(ids(await threads(`${by}&state=locked`))).toEqual([locked]);
		const gone = await threads(`${by}&state=removed`);
		expect(ids(gone)).toEqual([removed]);
		expect(gone.items[0]).toMatchObject({
			removedBy: { id: mod.id },
			state: "removedByStaff",
		});

		const byCategory = await threads(`${by}&category=${tags[3]}`);
		expect(ids(byCategory)).toEqual([plain]);
		expect(byCategory.items[0]?.categories).toMatchObject([{ name: "Guides" }]);
		expect(byCategory.counts).toEqual({
			all: 1,
			archived: 0,
			locked: 0,
			pinned: 0,
			removed: 0,
		});

		// Escaped and case-insensitive: "c++ (" is a literal, not a pattern.
		const q = encodeURIComponent("c++ (TIPS");
		const search = await threads(`${by}&q=${q}`);
		expect(ids(search)).toEqual([plain]);
		expect(search.counts).toEqual({
			all: 1,
			archived: 0,
			locked: 0,
			pinned: 0,
			removed: 1,
		});

		const nobody = await threads("author=76561190000000000");
		expect(nobody).toMatchObject({ items: [], total: 0 });
	});

	test("threads sort by last activity, newest, most replies and most views", async () => {
		const erin = await makeUser();
		const by = `author=${erin.id}`;
		const old = await makeThread(erin, { title: "old but busy" });
		const viewed = await makeThread(erin, { title: "much viewed" });
		const fresh = await makeThread(erin, { title: "fresh" });
		const at = (minutes: number) => new Date(Date.now() - minutes * 60_000);
		const set = (id: string, fields: Record<string, unknown>) =>
			ForumThreadModel.updateOne({ _id: id }, { $set: fields });
		await set(old, {
			commentCount: 40,
			createdAt: at(300),
			lastActivityAt: at(1),
			viewCount: 50,
		});
		await set(viewed, {
			commentCount: 3,
			createdAt: at(200),
			lastActivityAt: at(150),
			viewCount: 900,
		});
		await set(fresh, { createdAt: at(100), lastActivityAt: at(100) });

		expect(ids(await threads(by))).toEqual([old, fresh, viewed]);
		expect(ids(await threads(`${by}&sort=activity`))).toEqual([
			old,
			fresh,
			viewed,
		]);
		expect(ids(await threads(`${by}&sort=newest`))).toEqual([
			fresh,
			viewed,
			old,
		]);
		expect(ids(await threads(`${by}&sort=replies`))).toEqual([
			old,
			viewed,
			fresh,
		]);
		expect(ids(await threads(`${by}&sort=views`))).toEqual([
			viewed,
			old,
			fresh,
		]);
		// Without a filter the page comes sorted the same way.
		const top = await threads("sort=views&limit=1");
		expect(ids(top)).toEqual([viewed]);
		const bad = await call("GET", `${BASE}/threads?sort=random`, mod);
		expect(bad.status).toBe(400);
	});

	test("replies sort newest or oldest first", async () => {
		const finn = await makeUser();
		const threadId = await makeThread(alice);
		const first = await makeReply(finn, threadId, "first");
		const second = await makeReply(finn, threadId, "second");
		await ForumCommentModel.updateOne(
			{ _id: first },
			{ $set: { createdAt: new Date(Date.now() - 60_000) } }
		);
		const by = `author=${finn.id}`;
		expect(ids(await replies(by))).toEqual([second, first]);
		expect(ids(await replies(`${by}&sort=oldest`))).toEqual([first, second]);
		const bad = await call("GET", `${BASE}/replies?sort=liked`, mod);
		expect(bad.status).toBe(400);
	});

	test("replies: state, thread and author filters, windowed search", async () => {
		const dave = await makeUser();
		const threadId = await makeThread(alice, { title: "Map feedback" });
		const kept = await makeReply(dave, threadId, "the red spawn is too open");
		const gone = await makeReply(dave, threadId, "red spawn sucks, so do you");
		const old = await makeReply(dave, threadId, "red spawn was fine in 2019");
		await ForumCommentModel.updateOne(
			{ _id: old },
			{ $set: { createdAt: new Date(Date.now() - 200 * 86_400_000) } }
		);
		expect((await act(mod, "replies", gone, "remove")).status).toBe(200);

		const inThread = await replies(`thread=${threadId}`);
		expect(inThread.counts).toEqual({ removed: 1, visible: 2 });
		expect(ids(inThread)).toEqual([kept, old]);
		expect(inThread.items[0]?.thread).toEqual({
			id: threadId,
			title: "Map feedback",
		});
		const removed = await replies(`author=${dave.id}&state=removed`);
		expect(ids(removed)).toEqual([gone]);
		const all = await replies(`author=${dave.steamId}&state=all`);
		expect(all.total).toBe(3);

		const windowed = await replies("q=RED%20SPAWN&state=all");
		expect(windowed.searchWindowDays).toBe(90);
		expect(ids(windowed).sort()).toEqual([kept, gone].sort());
		const bounded = await replies(`q=red%20spawn&state=all&thread=${threadId}`);
		expect(bounded.searchWindowDays).toBeNull();
		expect(bounded.total).toBe(3);
	});
});

interface StaffCategories {
	items: { id: string; name: string; threadCount: number }[];
}

describe("categories", () => {
	test("the staff list counts threads; a saved order is what the site shows", async () => {
		const mine = await ForumCategoryModel.create({ name: "Counted" });
		const id = String(mine._id);
		await makeThread(alice, { tagIds: [id] });
		await makeThread(bob, { tagIds: [id] });
		const before = await getJson<StaffCategories>(`${BASE}/categories`, mod);
		expect(before.items.find((c) => c.id === id)?.threadCount).toBe(2);

		const order = ids(before).reverse();
		const path = `${BASE}/categories/reorder`;
		const res = await call("POST", path, admin, { ids: order });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ids: order });
		const site = await getJson<{ items: { id: string; priority: number }[] }>(
			"/api/forum/categories",
			null
		);
		expect(ids(site)).toEqual(order);
		expect(site.items.map((c) => c.priority)).toEqual(order.map((_, i) => i));
		expect(await logged(admin, REORDER_LOG_RE)).toBe(1);

		// A list that is not the whole current set is refused.
		const stale = await call("POST", path, admin, { ids: order.slice(1) });
		expect(stale.status).toBe(409);
		expect(await codeOf(stale)).toBe("CATEGORY_LIST_CHANGED");
		const twice = await call("POST", path, admin, {
			ids: [...order.slice(1), order[1]],
		});
		expect(twice.status).toBe(400);
		expect(await codeOf(twice)).toBe("INVALID_ORDER");
		const after = await getJson<StaffCategories>(`${BASE}/categories`, mod);
		expect(ids(after)).toEqual(order);
	});

	test("a name that is taken is refused, a new colour is not", async () => {
		const path = "/api/forum/categories";
		const mine = await ForumCategoryModel.create({ name: "Map making" });
		const same = await call("POST", path, admin, { name: "map Making" });
		expect(same.status).toBe(409);
		expect(await codeOf(same)).toBe("CATEGORY_NAME_TAKEN");

		const own = `${path}/${mine._id}`;
		const renamed = await call("PATCH", own, admin, { name: "HELP" });
		expect(renamed.status).toBe(409);
		expect(await codeOf(renamed)).toBe("CATEGORY_NAME_TAKEN");
		const kept = await ForumCategoryModel.findById(mine._id).lean();
		expect(kept?.name).toBe("Map making");

		// Its own name again, or in other capitals, is free.
		const coloured = { color: "123456", name: "Map making" };
		expect((await call("PATCH", own, admin, coloured)).status).toBe(200);
		const capitals = { name: "Map Making" };
		expect((await call("PATCH", own, admin, capitals)).status).toBe(200);

		// Two that had one name before this rule can still be edited.
		const twin = await ForumCategoryModel.create({ name: "Map Making" });
		const twinPath = `${path}/${twin._id}`;
		const edit = { color: "654321", name: "Map Making" };
		expect((await call("PATCH", twinPath, admin, edit)).status).toBe(200);
	});

	test("create, edit and delete write their own staff log rows", async () => {
		const created = await call("POST", "/api/forum/categories", admin, {
			color: "abcdef",
			name: "Events",
		});
		expect(created.status).toBe(201);
		const { id } = (await created.json()) as { id: string };
		const createdLog = new RegExp(
			`created forum category "Events" \\(${id}\\)`
		);
		expect(await logged(admin, createdLog)).toBe(1);

		const threadId = await makeThread(alice, { tagIds: [id] });
		const path = `/api/forum/categories/${id}`;
		const edited = await call("PATCH", path, admin, {
			name: "Community events",
		});
		expect(edited.status).toBe(200);
		const editedLog = new RegExp(
			`edited forum category "Events" \\(${id}\\) \\(name: "Events" -> "Community events"\\)`
		);
		expect(await logged(admin, editedLog)).toBe(1);

		// An empty colour takes the colour away; a wrong one is refused.
		const plain = await call("PATCH", path, admin, { color: "" });
		expect(plain.status).toBe(200);
		expect(((await plain.json()) as { color: string }).color).toBe("");
		const plainLog = new RegExp(
			`edited forum category "Community events" \\(${id}\\) \\(color: "abcdef" -> ""\\)`
		);
		expect(await logged(admin, plainLog)).toBe(1);
		const wrong = await call("PATCH", path, admin, { color: "blue" });
		expect(wrong.status).toBe(400);

		const deleted = await call("DELETE", path, admin);
		expect(deleted.status).toBe(200);
		const deletedLog = new RegExp(
			`deleted forum category "Community events" \\(${id}\\), taken off 1 threads`
		);
		expect(await logged(admin, deletedLog)).toBe(1);
		expect((await threadOf(threadId))?.tagIds).toEqual([]);

		// A moderator still cannot manage categories.
		const denied = await call("POST", "/api/forum/categories", mod, {
			name: "Nope",
		});
		expect(denied.status).toBe(403);
		// One specific row per change, not the generic "POST /api/..." row.
		expect(await logged(admin, CATEGORIES_PATH_RE)).toBe(0);
	});
});
