// Staff bulk actions on activity posts and comments (#1214) over HTTP, POST
// /api/social/staff/content/bulk: only staff may call it, each row is checked
// and logged on its own, rows that cannot change are skipped with a reason,
// and "select all matching" acts on the list filter.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	CONTENT_BULK_MAX,
	type ContentBulkResult,
} from "@hype/contracts/content-bulk";

import {
	makeComment,
	makePost,
	makeWallComment,
	SOCIAL_STAFF,
} from "../../testing/staff-content-fixtures";
import {
	call,
	codeOf,
	db,
	logged,
	newId,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-content-harness";

const { GuestbookPostModel, PostModel, RateLimitModel, ReplyModel } = db;

const BULK = `${SOCIAL_STAFF}/content/bulk`;
const SPAM_RE = /bulk spam wave/;

let alice: TestUser;
let bob: TestUser;
let mod: TestUser;
let mod2: TestUser;

beforeAll(async () => {
	({ alice, bob, mod, mod2 } = await setUpCast());
}, 60_000);

// The route takes 20 bulk actions a minute per staff account.
beforeEach(async () => {
	await RateLimitModel.deleteMany({});
});

afterAll(tearDown, 60_000);

const bulk = (user: TestUser | null, body: Record<string, unknown>) =>
	call("POST", BULK, user, body);

async function bulkOk(user: TestUser, body: Record<string, unknown>) {
	const res = await bulk(user, body);
	expect(res.status).toBe(200);
	return (await res.json()) as ContentBulkResult;
}

const postOf = (id: string) => PostModel.findById(id).lean();

describe("who may call it", () => {
	test("signed out 401, a player 403, and nothing changes", async () => {
		const id = await makePost(alice);
		const body = { action: "remove", ids: [id], kind: "post", reason: "spam" };
		expect((await bulk(null, body)).status).toBe(401);
		expect((await bulk(bob, body)).status).toBe(403);
		expect((await postOf(id))?.deleted ?? 0).toBe(0);
	});

	test("ids or a filter, a reason to remove, and only posts are pinned", async () => {
		const ids = [await makePost(alice)];
		const reason = "spam";
		for (const body of [
			{ action: "remove", kind: "post", reason },
			{ action: "remove", filter: { state: "all" }, ids, kind: "post", reason },
			{ action: "remove", ids, kind: "post" },
			{ action: "pin", ids, kind: "comment" },
			{
				action: "pin",
				ids: Array.from({ length: CONTENT_BULK_MAX + 1 }, newId),
				kind: "post",
			},
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one bad request after another
			expect((await bulk(mod, body)).status).toBe(400);
		}
	});
});

describe("remove and restore", () => {
	test("posts: staff of the same role and unknown ids are skipped, each one is logged", async () => {
		const one = await makePost(alice);
		const two = await makePost(bob);
		const staff = await makePost(mod2);
		const gone = newId();
		const reason = "bulk spam wave";
		const ids = [one, two, staff, gone];
		const result = await bulkOk(mod, {
			action: "remove",
			ids,
			kind: "post",
			reason,
		});
		expect(result.changed).toEqual([one, two]);
		expect(result.skipped.map((s) => s.id)).toEqual([staff, gone]);
		expect(result.skipped[1]?.why).toBe("not found");
		expect((await postOf(one))?.deleted).toBe(2);
		expect((await postOf(staff))?.deleted ?? 0).toBe(0);
		expect(await logged(mod, SPAM_RE)).toBe(2);

		const back = await bulkOk(mod, {
			action: "restore",
			ids: [one, two],
			kind: "post",
			reason: "mistake",
		});
		expect(back.changed).toEqual([one, two]);
		expect((await postOf(two))?.deleted ?? 0).toBe(0);
	});

	test("feed comments and profile comments", async () => {
		const { id: comment } = await makeComment(bob, alice);
		const wall = await makeWallComment(bob, alice);
		const reason = "insults";
		for (const [kind, id] of [
			["comment", comment],
			["wall", wall],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one kind after another
			const removed = await bulkOk(mod, {
				action: "remove",
				ids: [id],
				kind,
				reason,
			});
			expect(removed).toEqual({ changed: [id], skipped: [] });
			const again = await bulkOk(mod, {
				action: "remove",
				ids: [id],
				kind,
				reason,
			});
			expect(again.skipped).toEqual([{ id, why: "already removed" }]);
		}
		expect((await ReplyModel.findById(comment).lean())?.deleted).toBe(2);
		expect((await GuestbookPostModel.findById(wall).lean())?.deleted).toBe(2);
	});

	test("select all matching acts on the filter only", async () => {
		const hit = await makePost(bob, "zebra giveaway link");
		const miss = await makePost(alice, "zebra giveaway link");
		const result = await bulkOk(mod, {
			action: "remove",
			filter: { author: bob.steamId, q: "zebra giveaway", state: "visible" },
			kind: "post",
			reason: "scam link",
		});
		expect(result.changed).toEqual([hit]);
		expect((await postOf(miss))?.deleted ?? 0).toBe(0);
		const none = await bulk(mod, {
			action: "remove",
			filter: { author: bob.steamId, q: "zebra giveaway", state: "visible" },
			kind: "post",
			reason: "scam link",
		});
		expect(none.status).toBe(400);
		expect(await codeOf(none)).toBe("BULK_SIZE");
	});
});

describe("pins on the home feed", () => {
	test("pin and unpin posts, up to the pin limit", async () => {
		const ids: string[] = [];
		for (let i = 0; i < 6; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: six posts in order
			ids.push(await makePost(alice));
		}
		const pinned = await bulkOk(mod, { action: "pin", ids, kind: "post" });
		expect(pinned.changed).toEqual(ids.slice(0, 5));
		expect(pinned.skipped.map((s) => s.id)).toEqual(ids.slice(5));
		expect((await postOf(ids[0] ?? ""))?.homePinnedAt).toBeTruthy();

		const off = await bulkOk(mod, { action: "unpin", ids, kind: "post" });
		expect(off.changed).toEqual(ids.slice(0, 5));
		expect(off.skipped).toEqual([{ id: ids[5] ?? "", why: "not pinned" }]);
	});
});
