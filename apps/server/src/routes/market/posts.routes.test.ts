// HTTP-level checks of /api/market/posts/*, part 1: who may call what (signed
// out, player, owner, mod, admin, banned), validation and the error shape,
// the idempotent create and the response shape (no trade URL secret, no
// database internals). Offers, reports and bumps over HTTP are in
// post-offers.routes.test.ts; limits, the sweep and the filters are covered
// at service level (services/market/trade-post*.test.ts).
import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import {
	call,
	codeOf,
	makePost,
	makeUser,
	ownItem,
	type PostBody,
	SECRET,
	sessionCookie,
	setupAppDatabase,
} from "./testing/posts-http";

const {
	LedgerEntryModel,
	NotificationModel,
	ServerLogModel,
	TradePostModel,
	UserModel,
} = await import("@hype/db");

setupAppDatabase();

describe("who may call what", () => {
	test("signed out: the board, the count, the catalogue and a post are public; everything else is 401", async () => {
		const owner = await makeUser();
		const { post } = await makePost(owner);
		for (const path of [
			"/market/posts",
			"/market/posts/count",
			"/market/posts/catalog?search=route",
			`/market/posts/${post.id}`,
			`/market/posts/${post.code}`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential assertions
			expect((await call("GET", path)).status).toBe(200);
		}
		const closed: [string, string, unknown?][] = [
			["GET", "/market/posts/mine"],
			["GET", "/market/posts/usage"],
			["GET", "/market/posts?fulfil=1"],
			["GET", "/market/posts?guild=1"],
			["GET", `/market/posts/${post.id}/offer-context`],
			["POST", "/market/posts", { wants: [{ kind: "offers" }] }],
			["PATCH", `/market/posts/${post.id}`, { wants: [{ kind: "offers" }] }],
			["POST", `/market/posts/${post.id}/bump`],
			["POST", `/market/posts/${post.id}/open`],
			["PUT", `/market/posts/${post.id}/auto-bump`, { on: true }],
			["POST", `/market/posts/${post.id}/close`],
			["POST", `/market/posts/${post.id}/offers`, { myGems: 1 }],
			["POST", `/market/posts/admin/${post.id}/close`, { reason: "spam ad" }],
		];
		for (const [method, path, body] of closed) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential assertions
			const res = await call(method, path, { body });
			expect(`${method} ${path} ${res.status}`).toBe(`${method} ${path} 401`);
		}
		expect((await TradePostModel.findById(post.id).lean())?.status).toBe(
			"open"
		);
	});

	test("another player cannot edit, bump or close someone's post (404, no change)", async () => {
		const owner = await makeUser();
		const stranger = await makeUser();
		const { hat, post } = await makePost(owner);
		const edit = await call("PATCH", `/market/posts/${post.id}`, {
			body: { hasItems: [hat.inv], wants: [{ kind: "offers" }] },
			user: stranger,
		});
		// The stranger does not own the item either way; the post is not theirs.
		expect(edit.status).toBe(404);
		expect(
			(await call("POST", `/market/posts/${post.id}/bump`, { user: stranger }))
				.status
		).toBe(404);
		expect(
			(await call("POST", `/market/posts/${post.id}/close`, { user: stranger }))
				.status
		).toBe(404);
		expect((await TradePostModel.findById(post.id).lean())?.status).toBe(
			"open"
		);
	});

	test("staff close: 403 for players, mod and admin may, a reason and a key are required", async () => {
		const owner = await makeUser();
		const player = await makeUser();
		const mod = await makeUser("mod");
		const admin = await makeUser("admin");
		const { post } = await makePost(owner);
		const path = `/market/posts/admin/${post.id}/close`;
		const body = { reason: "Selling for real money" };
		expect((await call("POST", path, { body, user: player })).status).toBe(403);
		expect((await call("POST", path, { body, user: owner })).status).toBe(403);
		expect(
			(await call("POST", path, { body: { reason: "x" }, user: mod })).status
		).toBe(400);
		const noKey = await call("POST", path, { body, key: null, user: mod });
		expect(noKey.status).toBe(400);
		expect(await codeOf(noKey)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		expect((await TradePostModel.findById(post.id).lean())?.status).toBe(
			"open"
		);
		const done = await call("POST", path, { body, user: mod });
		expect(done.status).toBe(200);
		expect((await done.json()) as PostBody).toMatchObject({
			closedReason: "staff",
			status: "closed",
		});
		const again = await call("POST", path, { body, user: admin });
		expect(again.status).toBe(409);
		expect(await codeOf(again)).toBe("POST_CLOSED");
		// Logged once with the reason, the poster told once.
		const logs = await ServerLogModel.find({ actorId: mod.id }).lean();
		expect(
			logs.filter((l) => l.message?.includes(`closed trade post ${post.code}`))
		).toHaveLength(1);
		expect(
			await NotificationModel.countDocuments({
				recipientId: owner.id,
				type: "market.post.closed",
			})
		).toBe(1);
		// Hidden from the public, still there for its owner with the reason.
		expect((await call("GET", `/market/posts/${post.id}`)).status).toBe(404);
		const own = await call("GET", `/market/posts/${post.id}`, { user: owner });
		expect(((await own.json()) as { staffReason: string }).staffReason).toBe(
			body.reason
		);
		// A second post, closed by an admin.
		const { post: second } = await makePost(owner);
		expect(
			(
				await call("POST", `/market/posts/admin/${second.id}/close`, {
					body,
					user: admin,
				})
			).status
		).toBe(200);
	});

	test("a banned player cannot post", async () => {
		const banned = await makeUser();
		const hat = await ownItem(banned);
		await UserModel.updateOne({ _id: banned.id }, { $set: { banned: true } });
		// Better Auth (1.7.25, admin plugin) refuses a new session to a banned
		// player outright.
		await expect(sessionCookie(banned.id)).rejects.toMatchObject({
			body: { code: "BANNED_USER" },
		});
		// The session made before the ban: 401 from the session layer or 403
		// from the posting check, either way no post is made.
		const res = await call("POST", "/market/posts", {
			body: { hasItems: [hat.inv], wants: [{ kind: "offers" }] },
			user: banned,
		});
		expect([401, 403]).toContain(res.status);
		expect(await TradePostModel.countDocuments({ userId: banned.id })).toBe(0);
	});
});

describe("creating and reading", () => {
	test("validation, ownership, text cleaning and the idempotent replay", async () => {
		const owner = await makeUser("user", { credits: 5000 });
		const other = await makeUser();
		const mine = await ownItem(owner);
		const theirs = await ownItem(other);
		const post = (postBody: unknown, postKey?: string) =>
			call("POST", "/market/posts", {
				body: postBody,
				key: postKey,
				user: owner,
			});
		const wants = [{ kind: "offers" }];
		// 9 create calls in this test: the limit is 10 an hour per player.
		expect((await post({ hasItems: [mine.inv] })).status).toBe(400);
		expect(
			(await post({ hasItems: [mine.inv], notes: "x".repeat(501), wants }))
				.status
		).toBe(400);
		expect(
			(await post({ hasItems: [mine.inv], wants: [{ kind: "keys" }] })).status
		).toBe(400);
		const link = await post({
			hasItems: [mine.inv],
			notes: "more at https://example.com",
			wants,
		});
		expect(link.status).toBe(400);
		expect(await codeOf(link)).toBe("LINKS_NOT_ALLOWED");
		const stolen = await post({ hasItems: [theirs.inv], wants });
		expect(stolen.status).toBe(409);
		expect(await codeOf(stolen)).toBe("ITEM_UNAVAILABLE");
		const tooRich = await post({ hasCredits: "50.01", wants });
		expect(await codeOf(tooRich)).toBe("INSUFFICIENT");
		const badMoney = await post({ hasCredits: "1e3", wants });
		expect(await codeOf(badMoney)).toBe("INVALID_AMOUNT");
		expect(await TradePostModel.countDocuments({ userId: owner.id })).toBe(0);

		const key = randomUUID();
		const body = {
			hasCredits: "12.50",
			hasItems: [mine.inv],
			notes: "Clean hat",
			wants: [{ amount: "3.00", kind: "credits" }, { kind: "offers" }],
		};
		const first = await post(body, key);
		expect(first.status).toBe(201);
		const created = (await first.json()) as PostBody;
		expect(created.has.credits).toBe(1250);
		expect(created.wants).toMatchObject([
			{ amount: 300, kind: "credits" },
			{ amount: null, kind: "offers" },
		]);
		const replay = await post(body, key);
		expect(replay.status).toBe(201);
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		expect(((await replay.json()) as PostBody).id).toBe(created.id);
		expect(await TradePostModel.countDocuments({ userId: owner.id })).toBe(1);
		// Posting moved nothing.
		expect(await LedgerEntryModel.countDocuments({ userId: owner.id })).toBe(0);
		const mineList = await call("GET", "/market/posts/mine", { user: owner });
		expect(
			((await mineList.json()) as { items: PostBody[] }).items
		).toHaveLength(1);
		const count = await call("GET", "/market/posts/count");
		expect(((await count.json()) as { open: number }).open).toBeGreaterThan(0);
	});

	test("no response contains a trade URL secret, and the poster has exactly the public fields", async () => {
		const owner = await makeUser("user", { gems: 10 });
		const viewer = await makeUser();
		const { post } = await makePost(owner, { hasGems: 5 });
		const responses = await Promise.all([
			call("GET", "/market/posts"),
			call("GET", `/market/posts?user=${owner.steamId}`, { user: viewer }),
			call("GET", `/market/posts/${post.id}`),
			call("GET", `/market/posts/${post.code}`, { user: viewer }),
			call("GET", `/market/posts/${post.id}`, { user: owner }),
			call("GET", `/market/posts/${post.id}/offer-context`, { user: viewer }),
			call("GET", "/market/posts/mine", { user: owner }),
		]);
		for (const res of responses) {
			expect(res.status).toBe(200);
			// biome-ignore lint/performance/noAwaitInLoops: sequential assertions
			const text = await res.text();
			expect(text).not.toContain(SECRET);
			expect(text).not.toContain("secret");
			expect(text).not.toContain("_id");
			expect(text).not.toContain("__v");
		}
		const board = (await (
			await call("GET", `/market/posts?user=${owner.steamId}`)
		).json()) as { items: PostBody[]; nextCursor: string | null };
		expect(Object.keys(board).sort()).toEqual(["items", "nextCursor"]);
		const [row] = board.items;
		expect(Object.keys(row ?? {}).sort()).toEqual([
			"allowOffers",
			"bumpedAt",
			"closedAt",
			"closedReason",
			"code",
			"createdAt",
			"expiresAt",
			"has",
			"id",
			"isOwner",
			"nextBumpAt",
			"notes",
			"offerCount",
			"status",
			"user",
			"wants",
		]);
		expect(Object.keys(row?.user ?? {}).sort()).toEqual([
			"avatar",
			"flair",
			"legacyId",
			"level",
			"name",
			"nameColor",
			"steamId",
			"userId",
			"username",
		]);
		expect(row?.offerCount).toBeNull();
	});
});
