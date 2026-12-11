// Staff console posts manager over HTTP (/api/social/staff): role matrix,
// remove and restore read back through the public routes, counters, the
// equal-or-higher-role rule and the staff log rows. Lists and the site's own
// delete routes are in ./staff-content-lists.test.ts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ContentRow } from "../../testing/staff-content-fixtures";
import {
	SOCIAL_STAFF as BASE,
	makeComment,
	makePost,
	makeWallComment,
	removeContent as remove,
	restoreContent as restore,
} from "../../testing/staff-content-fixtures";
import type { TestUser } from "../../testing/staff-content-harness";
import {
	call,
	codeOf,
	db,
	getJson,
	logged,
	makeUser,
	newId,
	setUpCast,
	tearDown,
} from "../../testing/staff-content-harness";

const { DELETED, PostModel, ProfileCommentModel } = db;

let alice: TestUser;
let bob: TestUser;
let mod: TestUser;
let mod2: TestUser;
let admin: TestUser;
let root: TestUser;

beforeAll(async () => {
	({ admin, alice, bob, mod, mod2, root } = await setUpCast());
}, 60_000);

afterAll(tearDown, 60_000);

const deletedOf = async (postId: string) =>
	(await PostModel.findById(postId).lean())?.deleted;

interface PublicPost {
	post: { deleted: number; message: string };
}
interface Ids {
	items: { id: string }[];
}

describe("role matrix", () => {
	test("the list: signed out 401, player 403, mod, admin and root 200", async () => {
		const statuses = await Promise.all(
			[null, alice, mod, admin, root].map(
				async (user) => (await call("GET", `${BASE}/content`, user)).status
			)
		);
		expect(statuses).toEqual([401, 403, 200, 200, 200]);
	});

	test("remove and restore: player 403 and nothing changes; mod, admin and root may", async () => {
		const postId = await makePost(alice);
		expect((await remove(null, "post", postId)).status).toBe(401);
		expect((await remove(bob, "post", postId)).status).toBe(403);
		expect((await restore(bob, "post", postId)).status).toBe(403);
		expect(await deletedOf(postId)).toBe(DELETED.visible);
		const removeAndRestore = async (staff: TestUser) => {
			const id = await makePost(alice);
			expect((await remove(staff, "post", id)).status).toBe(200);
			expect(await deletedOf(id)).toBe(DELETED.admin);
			expect((await restore(staff, "post", id)).status).toBe(200);
			expect(await deletedOf(id)).toBe(DELETED.visible);
		};
		for (const staff of [mod, admin, root]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential calls
			await removeAndRestore(staff);
		}
	});

	test("validation: unknown kind, bad id, missing or too short reason", async () => {
		const postId = await makePost(alice);
		expect((await remove(mod, "thread", postId)).status).toBe(400);
		expect((await remove(mod, "post", "nope")).status).toBe(400);
		expect((await remove(mod, "post", postId, "x")).status).toBe(400);
		const path = `${BASE}/content/post/${postId}/remove`;
		expect((await call("POST", path, mod, {})).status).toBe(400);
		const badKind = await call("GET", `${BASE}/content?kind=nope`, mod);
		expect(badKind.status).toBe(400);
		expect(await deletedOf(postId)).toBe(DELETED.visible);
		const missing = await remove(mod, "post", newId());
		expect(missing.status).toBe(404);
		expect(await codeOf(missing)).toBe("NOT_FOUND");
	});
});

describe("posts: remove and restore", () => {
	test("removed for everyone with who, when and why; restored; both logged", async () => {
		const postId = await makePost(alice, "buy cheap keys at example");
		const feedHas = async () =>
			(
				await getJson<Ids>(`/api/social/feed?author=${alice.steamId}`, bob)
			).items.some((p) => p.id === postId);
		expect(await feedHas()).toBe(true);

		const res = await remove(mod, "post", postId, "spam link");
		expect(res.status).toBe(200);
		expect((await res.json()) as ContentRow).toMatchObject({
			id: postId,
			removalReason: "spam link",
			removedBy: { id: mod.id },
			state: "removedByStaff",
		});
		const doc = await PostModel.findById(postId).lean();
		expect(doc?.deleted).toBe(DELETED.admin);
		expect(String(doc?.deletedById)).toBe(mod.id);
		expect(doc?.deletedReason).toBe("spam link");
		expect(doc?.deletedAt).toBeInstanceOf(Date);

		// Public routes: the text is gone and the feed no longer lists it.
		const hidden = await getJson<PublicPost>(
			`/api/social/posts/${postId}`,
			alice
		);
		expect(hidden.post).toMatchObject({ deleted: 2, message: "" });
		expect(await feedHas()).toBe(false);
		const removedLog = new RegExp(
			`removed feed post ${postId} by "${alice.steamId}".*reason: spam link`,
			"u"
		);
		expect(await logged(mod, removedLog)).toBe(1);

		// Already removed: 409 with a code.
		const again = await remove(admin, "post", postId);
		expect(again.status).toBe(409);
		expect(await codeOf(again)).toBe("ALREADY_REMOVED");

		const back = await restore(mod, "post", postId, "not spam after all");
		expect(back.status).toBe(200);
		expect((await back.json()) as ContentRow).toMatchObject({
			removalReason: null,
			removedBy: null,
			state: "visible",
		});
		const shown = await getJson<PublicPost>(
			`/api/social/posts/${postId}`,
			alice
		);
		expect(shown.post).toMatchObject({
			deleted: 0,
			message: "buy cheap keys at example",
		});
		expect(await feedHas()).toBe(true);
		const restoredLog = new RegExp(
			`restored feed post ${postId}.*reason: not spam after all`,
			"u"
		);
		expect(await logged(mod, restoredLog)).toBe(1);

		const notRemoved = await restore(mod, "post", postId);
		expect(notRemoved.status).toBe(409);
		expect(await codeOf(notRemoved)).toBe("NOT_REMOVED");
	});

	test("a post its author deleted is not restorable by staff", async () => {
		const postId = await makePost(alice);
		const own = await call("DELETE", `/api/social/posts/${postId}`, alice);
		expect(await own.json()).toEqual({ deleted: DELETED.author });
		const refused = async (staff: TestUser) => {
			const res = await restore(staff, "post", postId);
			expect(res.status).toBe(409);
			expect(await codeOf(res)).toBe("REMOVED_BY_AUTHOR");
		};
		await refused(mod);
		await refused(root);
		expect(await deletedOf(postId)).toBe(DELETED.author);
	});
});

describe("comments and wall comments keep the counters right", () => {
	test("a removed feed comment leaves the post's count and comes back on restore", async () => {
		const { id, postId } = await makeComment(bob, alice);
		const count = async () =>
			(await PostModel.findById(postId).lean())?.commentCount;
		const publicIds = async () =>
			(
				await getJson<Ids>(`/api/social/posts/${postId}/comments`, alice)
			).items.map((c) => c.id);
		expect(await count()).toBe(1);
		expect(await publicIds()).toEqual([id]);

		const res = await remove(mod, "comment", id, "insult");
		expect(res.status).toBe(200);
		expect((await res.json()) as ContentRow).toMatchObject({
			state: "removedByStaff",
			target: { id: alice.id },
		});
		expect(await count()).toBe(0);
		expect(await publicIds()).toEqual([]);
		const removedLog = new RegExp(
			`removed feed comment ${id} .*on post ${postId}.*reason: insult`,
			"u"
		);
		expect(await logged(mod, removedLog)).toBe(1);

		expect((await restore(mod, "comment", id)).status).toBe(200);
		expect(await count()).toBe(1);
		expect(await publicIds()).toEqual([id]);
		expect(
			await logged(mod, new RegExp(`restored feed comment ${id}`, "u"))
		).toBe(1);
	});

	test("a wall comment is hidden on the profile and shown again after restore", async () => {
		const id = await makeWallComment(bob, alice);
		const wallIds = async () =>
			(
				await getJson<Ids>(
					`/api/social/profiles/${alice.steamId}/comments`,
					bob
				)
			).items.map((c) => c.id);
		expect(await wallIds()).toContain(id);

		const res = await remove(mod, "wall", id, "harassment");
		expect(res.status).toBe(200);
		expect((await res.json()) as ContentRow).toMatchObject({
			author: { id: bob.id },
			removalReason: "harassment",
			state: "removedByStaff",
			target: { id: alice.id },
		});
		expect(await wallIds()).not.toContain(id);
		const removedLog = new RegExp(
			`removed profile comment ${id} .*reason: harassment`,
			"u"
		);
		expect(await logged(mod, removedLog)).toBe(1);

		expect((await restore(mod, "wall", id)).status).toBe(200);
		expect(await wallIds()).toContain(id);
	});

	test("the wall owner's own delete is not restorable; a staff owner removing with a reason is", async () => {
		const byOwner = await makeWallComment(bob, alice);
		const path = `/api/social/profiles/comments/${byOwner}`;
		expect((await call("DELETE", path, alice)).status).toBe(200);
		const refused = await restore(mod, "wall", byOwner);
		expect(refused.status).toBe(409);
		expect(await codeOf(refused)).toBe("REMOVED_BY_AUTHOR");

		// A comment on a moderator's own wall, removed in the console: a staff removal.
		const onModWall = await makeWallComment(bob, mod);
		expect((await remove(mod, "wall", onModWall)).status).toBe(200);
		const doc = await ProfileCommentModel.findById(onModWall).lean();
		expect(doc?.deleted).toBe(DELETED.admin);
		expect((await restore(mod2, "wall", onModWall)).status).toBe(200);
	});
});

describe("roles: nobody acts on equal or higher, or on their own content", () => {
	test("remove: equal or higher role 403, own content 400, lower role and root pass", async () => {
		const denied: [TestUser, TestUser][] = [
			[mod, mod2],
			[mod, admin],
			[mod, root],
			[admin, root],
		];
		const refuse = async (actor: TestUser, author: TestUser) => {
			const id = await makePost(author);
			const res = await remove(actor, "post", id);
			expect(res.status).toBe(403);
			expect(await codeOf(res)).toBe("FORBIDDEN");
			expect(await deletedOf(id)).toBe(DELETED.visible);
		};
		for (const [actor, author] of denied) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential calls
			await refuse(actor, author);
		}
		const own = await makePost(mod);
		const self = await remove(mod, "post", own);
		expect(self.status).toBe(400);
		expect(await codeOf(self)).toBe("CANNOT_MODIFY_SELF");
		expect(await deletedOf(own)).toBe(DELETED.visible);

		const modPost = await makePost(mod);
		expect((await remove(admin, "post", modPost)).status).toBe(200);
		const adminPost = await makePost(admin);
		expect((await remove(root, "post", adminPost)).status).toBe(200);
		const otherRoot = await makeUser("root");
		const rootPost = await makePost(otherRoot);
		expect((await remove(root, "post", rootPost)).status).toBe(200);
	});

	test("restore: not your own content, not content of an equal role, not a removal by a higher role", async () => {
		// An admin removed a moderator's post: that moderator cannot restore it.
		const modPost = await makePost(mod);
		expect((await remove(admin, "post", modPost)).status).toBe(200);
		const self = await restore(mod, "post", modPost);
		expect(self.status).toBe(400);
		expect(await codeOf(self)).toBe("CANNOT_MODIFY_SELF");
		// Nor can another moderator (the author has an equal role).
		expect((await restore(mod2, "post", modPost)).status).toBe(403);
		expect(await deletedOf(modPost)).toBe(DELETED.admin);

		// An admin removed a player's post: a moderator does not undo it.
		const byAdmin = await makePost(alice);
		expect((await remove(admin, "post", byAdmin)).status).toBe(200);
		const lower = await restore(mod, "post", byAdmin);
		expect(lower.status).toBe(403);
		expect(await codeOf(lower)).toBe("FORBIDDEN");
		expect(await deletedOf(byAdmin)).toBe(DELETED.admin);
		expect((await restore(root, "post", byAdmin)).status).toBe(200);

		// A moderator's removal is undone by another moderator or an admin.
		const byMod = await makePost(alice);
		expect((await remove(mod, "post", byMod)).status).toBe(200);
		expect((await restore(mod2, "post", byMod)).status).toBe(200);
		expect((await remove(mod, "post", byMod)).status).toBe(200);
		expect((await restore(admin, "post", byMod)).status).toBe(200);
		expect(await deletedOf(byMod)).toBe(DELETED.visible);
	});
});
