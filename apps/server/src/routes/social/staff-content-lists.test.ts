// Staff console posts manager over HTTP, second part: the list
// (GET /api/social/staff/content: state, author, search, counts, paging) and
// the staff log rows of staff deletes made with the site's own delete routes.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	SOCIAL_STAFF as BASE,
	type ContentPage,
	makeComment,
	makePost,
	makeWallComment,
	removeContent as remove,
	restoreContent as restore,
} from "../../testing/staff-content-fixtures";
import {
	call,
	codeOf,
	db,
	getJson,
	logged,
	makeUser,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-content-harness";

const { ReplyModel, DELETED, PostModel, ProfileCommentModel, ServerLogModel } =
	db;

let alice: TestUser;
let bob: TestUser;
let mod: TestUser;
let mod2: TestUser;
let admin: TestUser;

beforeAll(async () => {
	({ admin, alice, bob, mod, mod2 } = await setUpCast());
}, 60_000);

afterAll(tearDown, 60_000);

const list = (query: string) =>
	getJson<ContentPage>(`${BASE}/content?${query}`, mod);

const ids = (page: ContentPage) => page.items.map((r) => r.id);

describe("staff deletes on the site's own routes are logged too", () => {
	test("a moderator deleting a post, a feed comment and a wall comment writes one row each", async () => {
		const postId = await makePost(alice);
		const post = await call("DELETE", `/api/social/posts/${postId}`, mod2);
		expect(await post.json()).toEqual({ deleted: DELETED.admin });
		const postLog = new RegExp(
			`deleted feed post ${postId} by "${alice.steamId}"`
		);
		expect(await logged(mod2, postLog)).toBe(1);

		const comment = await makeComment(bob, alice);
		const deleted = await call(
			"DELETE",
			`/api/social/comments/${comment.id}`,
			mod2
		);
		expect(await deleted.json()).toEqual({ deleted: DELETED.admin });
		const commentLog = new RegExp(`feed comment ${comment.id}`);
		expect(await logged(mod2, commentLog)).toBe(1);
		const parent = await PostModel.findById(comment.postId).lean();
		expect(parent?.commentCount).toBe(0);

		const wallId = await makeWallComment(bob, alice);
		const wall = await call(
			"DELETE",
			`/api/social/profiles/comments/${wallId}`,
			mod2
		);
		expect(wall.status).toBe(200);
		const wallDoc = await ProfileCommentModel.findById(wallId).lean();
		expect(wallDoc?.deleted).toBe(DELETED.admin);
		const wallLog = new RegExp(`deleted profile comment ${wallId}`);
		expect(await logged(mod2, wallLog)).toBe(1);

		// The list shows them as staff removals without a reason, and they are restorable.
		const removed = await list(`state=removed&author=${alice.id}`);
		expect(removed.items.find((r) => r.id === postId)).toMatchObject({
			removalReason: null,
			removedBy: { id: mod2.id },
			state: "removedByStaff",
		});
		expect((await restore(mod, "post", postId)).status).toBe(200);
	});

	test("a player deleting their own content writes no staff log row", async () => {
		const before = await ServerLogModel.countDocuments({});
		const postId = await makePost(alice);
		const own = await call("DELETE", `/api/social/posts/${postId}`, alice);
		expect(await own.json()).toEqual({ deleted: DELETED.author });
		const wallId = await makeWallComment(alice, bob);
		await call("DELETE", `/api/social/profiles/comments/${wallId}`, alice);
		const comment = await makeComment(alice, bob);
		await call("DELETE", `/api/social/comments/${comment.id}`, alice);
		expect(await ServerLogModel.countDocuments({})).toBe(before);

		const row = (await list(`state=removed&author=${alice.id}`)).items.find(
			(r) => r.id === postId
		);
		expect(row).toMatchObject({
			removedBy: { id: alice.id },
			state: "removedByAuthor",
		});
	});
});

describe("GET /content: filters, search and counts", () => {
	test("posts: state chips, counts, author in three spellings, text search, paging", async () => {
		const carol = await makeUser();
		const first = await makePost(carol, "pineapple on pizza is fine");
		await makePost(carol, "second thought about maps");
		const gone = await makePost(carol, "pineapple scam link");
		expect((await remove(mod, "post", gone)).status).toBe(200);

		const visible = await list(`author=${carol.steamId}`);
		expect(visible.counts).toEqual({ removed: 1, visible: 2 });
		expect(visible.filterAuthor).toMatchObject({ id: carol.id });
		expect(visible.total).toBe(2);
		expect(visible.items.every((r) => r.state === "visible")).toBe(true);
		expect(visible.items[0]?.author).toMatchObject({
			id: carol.id,
			role: "user",
			steamId: carol.steamId,
		});

		const removed = await list(`author=${carol.id}&state=removed`);
		expect(ids(removed)).toEqual([gone]);
		expect(removed.items[0]).toMatchObject({
			removedBy: { id: mod.id },
			state: "removedByStaff",
		});

		const account = BigInt(carol.steamId) - 76_561_197_960_265_728n;
		const steam3 = encodeURIComponent(`[U:1:${account}]`);
		const all = await list(`author=${steam3}&state=all&limit=2`);
		expect(all.total).toBe(3);
		expect(all.pages).toBe(2);
		expect(all.items).toHaveLength(2);
		const second = await list(`author=${carol.id}&state=all&limit=2&page=2`);
		expect(second.items).toHaveLength(1);

		const search = await list(`author=${carol.id}&q=pineapple&state=all`);
		expect(search.total).toBe(2);
		expect(search.counts).toEqual({ removed: 1, visible: 1 });
		expect(search.searchWindowDays).toBeNull();
		const visibleHit = await list(`author=${carol.id}&q=pineapple`);
		expect(ids(visibleHit)).toEqual([first]);

		const nobody = await list("author=76561190000000000");
		expect(nobody).toMatchObject({
			counts: { removed: 0, visible: 0 },
			filterAuthor: null,
			items: [],
			total: 0,
		});
	});

	test("each row says what the viewer may do, by the rules the actions enforce", async () => {
		const frank = await makeUser();
		const open = await makePost(frank);
		const byMod = await makePost(frank);
		const byAdmin = await makePost(frank);
		const byAuthor = await makePost(frank);
		expect((await remove(mod, "post", byMod)).status).toBe(200);
		expect((await remove(admin, "post", byAdmin)).status).toBe(200);
		await call("DELETE", `/api/social/posts/${byAuthor}`, frank);
		const canOf = async (viewer: TestUser) => {
			const page = await getJson<ContentPage>(
				`${BASE}/content?author=${frank.id}&state=all`,
				viewer
			);
			return Object.fromEntries(page.items.map((r) => [r.id, r.can]));
		};
		const no = { remove: false, restore: false };
		expect(await canOf(mod)).toEqual({
			[byAdmin]: no,
			[byAuthor]: no,
			[byMod]: { remove: false, restore: true },
			[open]: { remove: true, restore: false },
		});
		expect((await canOf(admin))[byAdmin]).toEqual({
			remove: false,
			restore: true,
		});

		// A moderator's own post and another moderator's post: no control for a moderator.
		const own = await makePost(mod);
		const peer = await makePost(mod2);
		const staffRows = async (viewer: TestUser, author: TestUser) =>
			(
				await getJson<ContentPage>(
					`${BASE}/content?author=${author.id}&limit=100`,
					viewer
				)
			).items;
		const mine = (await staffRows(mod, mod)).find((r) => r.id === own);
		expect(mine?.can).toEqual(no);
		const theirs = (await staffRows(mod, mod2)).find((r) => r.id === peer);
		expect(theirs?.can).toEqual(no);
		const asAdmin = (await staffRows(admin, mod2)).find((r) => r.id === peer);
		expect(asAdmin?.can).toEqual({ remove: true, restore: false });
	});

	test("sort: newest, oldest, most liked, most comments, recently removed; only where they apply", async () => {
		const gina = await makeUser();
		const by = `author=${gina.id}`;
		const quiet = await makePost(gina, "quiet post");
		const liked = await makePost(gina, "liked post");
		const talked = await makePost(gina, "talked about post");
		await PostModel.updateOne({ _id: liked }, { $set: { likeCount: 9 } });
		await PostModel.updateOne(
			{ _id: talked },
			{ $set: { commentCount: 5, likeCount: 2 } }
		);
		// Creation order, one minute apart, so newest and oldest are certain.
		const at = (minutes: number) => new Date(Date.now() - minutes * 60_000);
		await PostModel.updateOne({ _id: quiet }, { $set: { createdAt: at(30) } });
		await PostModel.updateOne({ _id: liked }, { $set: { createdAt: at(20) } });
		await PostModel.updateOne({ _id: talked }, { $set: { createdAt: at(10) } });

		expect(ids(await list(by))).toEqual([talked, liked, quiet]);
		expect(ids(await list(`${by}&sort=newest`))).toEqual([
			talked,
			liked,
			quiet,
		]);
		expect(ids(await list(`${by}&sort=oldest`))).toEqual([
			quiet,
			liked,
			talked,
		]);
		expect(ids(await list(`${by}&sort=liked`))).toEqual([liked, talked, quiet]);
		expect(ids(await list(`${by}&sort=comments`))).toEqual([
			talked,
			liked,
			quiet,
		]);

		// Removed in another order than written: quiet last.
		expect((await remove(mod, "post", talked)).status).toBe(200);
		expect((await remove(mod, "post", quiet)).status).toBe(200);
		await PostModel.updateOne({ _id: talked }, { $set: { deletedAt: at(5) } });
		const removed = `${by}&state=removed`;
		expect(ids(await list(`${removed}&sort=removed`))).toEqual([quiet, talked]);
		expect(ids(await list(removed))).toEqual([talked, quiet]);

		const refused = async (query: string, code: string) => {
			const res = await call("GET", `${BASE}/content?${query}`, mod);
			expect(res.status).toBe(400);
			expect(await codeOf(res)).toBe(code);
		};
		await refused(`${by}&sort=removed`, "INVALID_SORT");
		await refused("kind=wall&sort=liked", "INVALID_SORT");
		await refused("kind=comment&sort=comments", "INVALID_SORT");
		await refused("sort=random", "VALIDATION_ERROR");
		const comments = await list("kind=comment&sort=liked");
		expect(comments.page).toBe(1);
	});

	test("date range: From and To are days in the zone asked for, both included", async () => {
		const hana = await makeUser();
		const by = `author=${hana.id}&sort=oldest`;
		const day = (iso: string, text: string) =>
			makePost(hana, text).then(async (id) => {
				await PostModel.updateOne(
					{ _id: id },
					{ $set: { createdAt: new Date(iso) } }
				);
				return id;
			});
		const before = await day("2026-03-09T23:59:59.000Z", "the day before");
		const first = await day(
			"2026-03-10T00:00:00.000Z",
			"first second of the day"
		);
		const last = await day(
			"2026-03-11T23:59:59.000Z",
			"last second of the day"
		);
		const after = await day("2026-03-12T00:00:00.000Z", "the day after");

		const range = await list(`${by}&from=2026-03-10&to=2026-03-11`);
		expect(ids(range)).toEqual([first, last]);
		expect(range.counts).toEqual({ removed: 0, visible: 2 });
		expect(ids(await list(`${by}&from=2026-03-11`))).toEqual([last, after]);
		expect(ids(await list(`${by}&to=2026-03-09`))).toEqual([before]);
		expect(ids(await list(`${by}&from=&to=`))).toHaveLength(4);

		// Mar 10 in Singapore runs from Mar 9, 16:00 to Mar 10, 16:00 UTC.
		const day10 = `${by}&from=2026-03-10&to=2026-03-10`;
		expect(ids(await list(day10))).toEqual([first]);
		expect(ids(await list(`${day10}&timezone=Asia/Singapore`))).toEqual([
			before,
			first,
		]);
		// An unknown zone never fails the list: the days are UTC.
		expect(ids(await list(`${day10}&timezone=Nowhere`))).toEqual([first]);

		const backwards = await call(
			"GET",
			`${BASE}/content?from=2026-03-11&to=2026-03-10`,
			mod
		);
		expect(backwards.status).toBe(400);
		expect(await codeOf(backwards)).toBe("INVALID_RANGE");
		const notADate = await call("GET", `${BASE}/content?from=11.03.2026`, mod);
		expect(notADate.status).toBe(400);
		const noSuchDay = await call("GET", `${BASE}/content?to=2026-02-30`, mod);
		expect(noSuchDay.status).toBe(400);
	});

	test("comments: escaped substring search, a recent window unless an author is given", async () => {
		const dave = await makeUser();
		const recent = await makeComment(dave, alice, "is this a.b+c (really)?");
		const old = await makeComment(dave, alice, "old a.b+c (really) comment");
		await ReplyModel.updateOne(
			{ _id: old.id },
			{ $set: { createdAt: new Date(Date.now() - 200 * 86_400_000) } }
		);
		// Would match "a.b+c" as a pattern, not as text.
		await makeComment(dave, alice, "aXbbc (really) is not it");

		const q = encodeURIComponent("A.B+C (really");
		const windowed = await list(`kind=comment&q=${q}`);
		expect(windowed.searchWindowDays).toBe(90);
		expect(ids(windowed)).toEqual([recent.id]);
		expect(windowed.counts).toEqual({ removed: 0, visible: 1 });

		const byAuthor = await list(`kind=comment&q=${q}&author=${dave.id}`);
		expect(byAuthor.searchWindowDays).toBeNull();
		expect(ids(byAuthor)).toEqual([recent.id, old.id]);
		expect(byAuthor.items[0]?.target).toMatchObject({ id: alice.id });
		expect(byAuthor.items[0]?.kind).toBe("comment");
	});

	test("wall comments list with the wall owner; system posts are marked", async () => {
		const erin = await makeUser();
		const wallId = await makeWallComment(erin, alice);
		const wall = await list(`kind=wall&author=${erin.id}`);
		expect(wall.items).toHaveLength(1);
		expect(wall.items[0]).toMatchObject({
			id: wallId,
			kind: "wall",
			system: false,
			target: { id: alice.id },
		});

		await PostModel.create({
			kind: "daily_raid",
			message: "zebracorn",
			payload: { gamemode: "Payload" },
		});
		const system = await list("q=zebracorn");
		expect(system.items).toHaveLength(1);
		expect(system.items[0]).toMatchObject({ author: null, system: true });
		expect(system.items[0]?.message).toContain("daily raid");
	});
});
