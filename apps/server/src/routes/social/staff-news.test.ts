// Staff console news manager (/api/social/staff/blog, /patches): role matrix,
// lists with search and counts, and the publish / pin switch: a first publish
// creates the feed post exactly once (as the editor's full PATCH does), a
// re-publish creates none, an unpublished post is out of the feed until then
// (#4503), and every change leaves a specific audit row. Patch
// notes are a read-only archive: their refusals are in patch-archive.test.ts.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	StaffPostList,
	StaffPostStateResult,
} from "@hype/contracts/staff-events-news";

import {
	db,
	staffLogs as logs,
	makeUser,
	call as request,
	type TestUser,
	tearDown,
} from "../../testing/staff-events-news-harness";

const { BlogPostModel, mongoose, PatchModel, PostModel, ServerLogModel } = db;

/** Paths are given from /api/social on. */
const call = (
	method: string,
	path: string,
	user: TestUser | null,
	body?: unknown
) => request(method, `/api/social${path}`, user, body);

const list = async (path: string, user: TestUser) => {
	const res = await call("GET", path, user);
	expect(res.status).toBe(200);
	return (await res.json()) as StaffPostList;
};

const setState = async (path: string, body: unknown) => {
	const res = await call("PATCH", path, admin, body);
	expect(res.status).toBe(200);
	return (await res.json()) as StaffPostStateResult;
};

const LONG_AGO = new Date("2024-01-01T00:00:00Z");

/** A blog post straight in the database (a draft unless told otherwise). */
async function blog(over: Record<string, unknown> = {}): Promise<string> {
	const doc = await BlogPostModel.create({
		authorId: admin.id,
		content: "Hello **world**",
		publishedAt: LONG_AGO,
		title: "Post",
		visible: false,
		...over,
	});
	return String(doc._id);
}

let player: TestUser;
let mod: TestUser;
let admin: TestUser;

beforeAll(async () => {
	await mongoose.connection.asPromise();
	player = await makeUser();
	mod = await makeUser("mod");
	admin = await makeUser("admin");
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		BlogPostModel.deleteMany({}),
		PatchModel.deleteMany({}),
		PostModel.deleteMany({}),
		ServerLogModel.deleteMany({}),
	]);
});

afterAll(tearDown, 60_000);

describe("role matrix", () => {
	test("lists: signed out 401, player 403, mod and admin 200", async () => {
		for (const path of ["/staff/blog", "/staff/patches"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			expect((await call("GET", path, null)).status).toBe(401);
			expect((await call("GET", path, player)).status).toBe(403);
			expect((await call("GET", path, mod)).status).toBe(200);
			expect((await call("GET", path, admin)).status).toBe(200);
		}
	});

	test("state: player 403, mod 403, admin 200; a refusal changes nothing", async () => {
		const id = await blog();
		const path = `/staff/blog/${id}/state`;
		for (const user of [player, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call("PATCH", path, user, { visible: true });
			expect(res.status).toBe(403);
		}
		expect(await BlogPostModel.countDocuments({ visible: true })).toBe(0);
		expect(await PostModel.countDocuments({})).toBe(0);
		expect(await logs()).toHaveLength(0);
		const res = await call("PATCH", path, admin, { visible: true });
		expect(res.status).toBe(200);
	});
});

describe("lists", () => {
	test("blog: rows, state filter, title search and counts", async () => {
		const published = await blog({
			pinned: true,
			title: "Winter update",
			viewCount: 12,
			visible: true,
		});
		const draft = await blog({ authorId: undefined, title: "Roadmap draft" });

		const all = await list("/staff/blog", mod);
		expect(all).toMatchObject({
			counts: { all: 2, draft: 1, published: 1 },
			limit: 20,
			page: 1,
			pages: 1,
			total: 2,
		});
		const row = all.items.find((i) => i.id === published);
		expect(row).toMatchObject({
			announced: false,
			author: { id: admin.id, name: admin.name },
			href: `/blog/${published}`,
			pinned: true,
			publishedAt: LONG_AGO.toISOString(),
			publishedBefore: false,
			state: "published",
			title: "Winter update",
			viewCount: 12,
		});
		for (const key of ["_id", "content", "number"]) {
			expect(row).not.toHaveProperty(key);
		}
		expect(all.items.find((i) => i.id === draft)).toMatchObject({
			author: null,
			pinned: false,
			state: "draft",
		});

		const drafts = await list("/staff/blog?state=draft", mod);
		expect(drafts.items.map((i) => i.id)).toEqual([draft]);
		expect(drafts.total).toBe(1);
		const live = await list("/staff/blog?state=published", mod);
		expect(live.items.map((i) => i.id)).toEqual([published]);

		const found = await list("/staff/blog?q=WINTER", mod);
		expect(found.items.map((i) => i.id)).toEqual([published]);
		expect(found.counts).toEqual({ all: 1, draft: 0, published: 1 });
		expect((await list("/staff/blog?q=.*", mod)).total).toBe(0);
		expect((await call("GET", "/staff/blog?state=nope", mod)).status).toBe(400);
	});

	test("patch notes: number, link, search by number or title", async () => {
		await PatchModel.create([
			{ content: "a", number: "2.5", publishedAt: LONG_AGO, visible: true },
			{ content: "b", number: "2.6", title: "Balance pass" },
		]);
		const all = await list("/staff/patches", mod);
		expect(all.counts).toEqual({ all: 2, draft: 1, published: 1 });
		expect(all.items.find((i) => i.number === "2.5")).toMatchObject({
			href: "/patches/2.5",
			state: "published",
			title: "",
		});
		const byNumber = await list("/staff/patches?q=2.6", mod);
		expect(byNumber.items.map((i) => i.number)).toEqual(["2.6"]);
		const byTitle = await list("/staff/patches?q=balance", mod);
		expect(byTitle.items.map((i) => i.number)).toEqual(["2.6"]);
	});
});

describe("sort and the pinned filter", () => {
	const month = (m: number) => new Date(Date.UTC(2024, m, 1));

	test("blog: newest (default), oldest, title A to Z, most viewed, pinned only", async () => {
		await blog({
			publishedAt: month(2),
			pinned: true,
			title: "banana",
			viewCount: 5,
		});
		await blog({ publishedAt: month(0), title: "Apple", viewCount: 50 });
		await blog({
			publishedAt: month(1),
			title: "cherry",
			viewCount: 1,
			visible: true,
		});
		const titles = async (query = "") =>
			(await list(`/staff/blog${query}`, mod)).items.map((i) => i.title);

		expect(await titles()).toEqual(["banana", "cherry", "Apple"]);
		expect(await titles("?sort=newest")).toEqual(["banana", "cherry", "Apple"]);
		expect(await titles("?sort=oldest")).toEqual(["Apple", "cherry", "banana"]);
		// Case is ignored: "Apple" does not jump ahead for its capital alone.
		expect(await titles("?sort=title")).toEqual(["Apple", "banana", "cherry"]);
		expect(await titles("?sort=views")).toEqual(["Apple", "banana", "cherry"]);
		expect(await titles("?state=draft&sort=title")).toEqual([
			"Apple",
			"banana",
		]);

		const pinned = await list("/staff/blog?pinned=1", mod);
		expect(pinned.items.map((i) => i.title)).toEqual(["banana"]);
		expect(pinned.counts).toEqual({ all: 1, draft: 1, published: 0 });

		// Blog posts have no version.
		for (const query of ["?sort=version", "?sort=random", "?pinned=yes"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call("GET", `/staff/blog${query}`, mod);
			expect({ query, status: res.status }).toEqual({ query, status: 400 });
		}
	});

	test("patch notes: version, highest first, compares numbers as numbers", async () => {
		await PatchModel.create([
			{ content: "a", number: "2.9", publishedAt: month(2) },
			{ content: "b", number: "2.10", publishedAt: month(0) },
			{ content: "c", number: "10.0", pinned: true, publishedAt: month(1) },
		]);
		const numbers = async (query = "") =>
			(await list(`/staff/patches${query}`, mod)).items.map((i) => i.number);
		expect(await numbers()).toEqual(["2.9", "10.0", "2.10"]);
		expect(await numbers("?sort=version")).toEqual(["10.0", "2.10", "2.9"]);
		expect(await numbers("?sort=oldest")).toEqual(["2.10", "10.0", "2.9"]);
		expect(await numbers("?pinned=1")).toEqual(["10.0"]);
	});
});

describe("PATCH /staff/blog/:id/state", () => {
	test("the first publish creates the feed post exactly once; later ones none", async () => {
		const id = await blog({ title: "Big news" });
		const feedPosts = () => PostModel.find({ kind: "blog", refId: id }).lean();

		const first = await setState(`/staff/blog/${id}/state`, { visible: true });
		expect(first.firstPublish).toBe(true);
		expect(first.item).toMatchObject({
			id,
			publishedBefore: true,
			state: "published",
		});
		const stored = await BlogPostModel.findById(id).lean();
		expect(stored?.visible).toBe(true);
		expect(stored?.content).toBe("Hello **world**");
		expect(stored?.title).toBe("Big news");
		// The publish date becomes now, as with the editor.
		expect(Date.now() - (stored?.publishedAt?.getTime() ?? 0)).toBeLessThan(
			60_000
		);
		const posts = await feedPosts();
		expect(posts).toHaveLength(1);
		expect(String(stored?.feedPostId)).toBe(String(posts[0]?._id));

		const down = await setState(`/staff/blog/${id}/state`, { visible: false });
		expect(down.firstPublish).toBe(false);
		expect(down.item.state).toBe("draft");
		expect((await BlogPostModel.findById(id).lean())?.visible).toBe(false);

		const again = await setState(`/staff/blog/${id}/state`, { visible: true });
		expect(again.firstPublish).toBe(false);
		expect(again.item.state).toBe("published");
		expect(await feedPosts()).toHaveLength(1);
		expect(await PostModel.countDocuments({})).toBe(1);

		const rows = await logs();
		expect(rows.map((r) => String(r.actorId))).toEqual([
			admin.id,
			admin.id,
			admin.id,
		]);
		expect(rows[0]?.message).toContain(
			`set blog post "Big news" (${id}) (draft -> published), first publish: posted to the feed`
		);
		expect(rows[1]?.message).toContain("(published -> draft)");
		expect(rows[2]?.message).toContain("(draft -> published)");
		expect(rows[2]?.message).not.toContain("first publish");
	});

	test("the feed shows nothing of a post that is not published", async () => {
		const id = await blog({
			banner: "https://titan.tf/secret-banner.png",
			title: "Secret plans",
		});
		const path = `/staff/blog/${id}/state`;
		await setState(path, { visible: true });
		const postId = String(
			(await BlogPostModel.findById(id).lean())?.feedPostId
		);
		const read = async (url: string) =>
			await (await call("GET", url, null)).text();
		const feedIds = async () =>
			(
				JSON.parse(await read("/feed")) as { items: { id: string }[] }
			).items.map((post) => post.id);
		expect(await feedIds()).toEqual([postId]);
		expect(await read(`/posts/${postId}`)).toContain("Secret plans");

		await setState(path, { visible: false });
		expect(await feedIds()).toEqual([]);
		const hidden = await read(`/posts/${postId}`);
		for (const secret of ["Secret plans", "secret-banner", `/blog/${id}`]) {
			expect(hidden).not.toContain(secret);
		}

		await setState(path, { visible: true });
		expect(await feedIds()).toEqual([postId]);
		expect(await read(`/posts/${postId}`)).toContain("Secret plans");
	});

	test("both feed posts of an imported blog post go and come back, not one that staff removed", async () => {
		const feedPost = (deleted: 0 | 2) => ({
			deleted,
			kind: "blog" as const,
			payload: { legacyBlogId: 75 },
		});
		const [first, second, removed] = await PostModel.create([
			feedPost(0),
			feedPost(0),
			feedPost(2),
		]);
		const id = await blog({
			feedPostId: first?._id,
			legacyId: 75,
			visible: true,
		});
		const states = async () => {
			const posts = await PostModel.find({ kind: "blog" }).lean();
			return [first, second, removed].map(
				(post) =>
					posts.find((p) => String(p._id) === String(post?._id))?.deleted
			);
		};
		await setState(`/staff/blog/${id}/state`, { visible: false });
		expect(await states()).toEqual([1, 1, 2]);
		await setState(`/staff/blog/${id}/state`, { visible: true });
		expect(await states()).toEqual([0, 0, 2]);
	});

	test("publishing here equals publishing with the editor's full PATCH", async () => {
		const viaState = await blog({ title: "A" });
		const viaEditor = await blog({ title: "B" });
		await setState(`/staff/blog/${viaState}/state`, { visible: true });
		const res = await call("PATCH", `/blog/${viaEditor}`, admin, {
			content: "Hello **world**",
			title: "B",
			visible: true,
		});
		expect(res.status).toBe(200);
		const shape = async (id: string) => {
			const doc = await BlogPostModel.findById(id).lean();
			const post = await PostModel.findById(doc?.feedPostId).lean();
			return {
				banner: doc?.banner,
				content: doc?.content,
				hasFeedPost: Boolean(post),
				patchId: doc?.patchId ?? null,
				pinned: doc?.pinned,
				postKind: post?.kind,
				postRefType: post?.refType,
				publishedNow: Date.now() - (doc?.publishedAt?.getTime() ?? 0) < 60_000,
				visible: doc?.visible,
			};
		};
		expect(await shape(viaState)).toEqual(await shape(viaEditor));
		expect((await shape(viaState)).hasFeedPost).toBe(true);
	});

	test("pin and unpin leave the state, the date and the feed alone", async () => {
		const id = await blog({ title: "Pinned later", visible: true });
		const pinned = await setState(`/staff/blog/${id}/state`, { pinned: true });
		expect(pinned.item).toMatchObject({ pinned: true, state: "published" });
		expect(pinned.firstPublish).toBe(false);
		const stored = await BlogPostModel.findById(id).lean();
		expect(stored?.publishedAt?.toISOString()).toBe(LONG_AGO.toISOString());
		expect(await PostModel.countDocuments({})).toBe(0);
		const unpinned = await setState(`/staff/blog/${id}/state`, {
			pinned: false,
		});
		expect(unpinned.item.pinned).toBe(false);
		const rows = await logs();
		expect(rows[0]?.message).toContain("(pinned: no -> yes)");
		expect(rows[1]?.message).toContain("(pinned: yes -> no)");
	});

	test("validation: one of visible and pinned, nothing else; unknown id is 404", async () => {
		const id = await blog();
		for (const body of [
			{},
			{ title: "New title", visible: true },
			{ visible: "yes" },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call("PATCH", `/staff/blog/${id}/state`, admin, body);
			expect(res.status).toBe(400);
		}
		expect((await BlogPostModel.findById(id).lean())?.title).toBe("Post");
		const missing = String(new mongoose.Types.ObjectId());
		const res = await call("PATCH", `/staff/blog/${missing}/state`, admin, {
			visible: true,
		});
		expect(res.status).toBe(404);
		expect(await logs()).toHaveLength(0);
	});
});
