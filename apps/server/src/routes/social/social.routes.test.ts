// HTTP-level checks of the social routes: Idempotency-Key replay / reuse /
// concurrency on every create path, pure detail GETs + POST view counting,
// and the profile analysis endpoint. Needs the server env (like app.test.ts).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const db = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");

const { mongoose, PostModel, ProfileCommentModel, ProfileModel, CommentModel } =
	db;
const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

async function makeUser(role: string, n: number): Promise<TestUser> {
	const ctx = await auth.$context;
	const steamId = `765611980000${String(10_000 + n)}`;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `${role}-${n}`,
			role,
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.collection.insertOne({
		activityStreak: 0,
		gems: 0,
		name: `${role}-${n}`,
		steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId,
	};
}

const call = (
	method: string,
	path: string,
	{ body, key, user }: { body?: unknown; key?: string; user?: TestUser } = {}
) => {
	const headers: Record<string, string> = { origin: ORIGIN };
	if (user) {
		headers.cookie = user.cookie;
	}
	if (key) {
		headers["idempotency-key"] = key;
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	return app.request(path, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

let alice: TestUser;
let bob: TestUser;
let admin: TestUser;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all([
		db.UserModel.init(),
		db.IdempotencyRecordModel.init(),
		PostModel.init(),
		db.PostSubscriptionModel.init(),
	]);
	alice = await makeUser("user", 1);
	bob = await makeUser("user", 2);
	admin = await makeUser("admin", 3);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("POST /api/social/posts idempotency", () => {
	test("requires a key", async () => {
		const res = await call("POST", "/api/social/posts", {
			body: { content: "no key" },
			user: alice,
		});
		expect(res.status).toBe(400);
	});

	test("an exact replay returns the stored response, no second post", async () => {
		const key = randomUUID();
		const body = { content: "replay me" };
		const first = await call("POST", "/api/social/posts", {
			body,
			key,
			user: alice,
		});
		expect(first.status).toBe(201);
		const firstJson = (await first.json()) as { post: { id: string } };
		const again = await call("POST", "/api/social/posts", {
			body,
			key,
			user: alice,
		});
		expect(again.status).toBe(201);
		expect(again.headers.get("idempotent-replayed")).toBe("true");
		const againJson = (await again.json()) as { post: { id: string } };
		expect(againJson.post.id).toBe(firstJson.post.id);
		expect(
			await PostModel.countDocuments({ kind: "user", message: "replay me" })
		).toBe(1);
	});

	test("the same key with another payload is rejected", async () => {
		const key = randomUUID();
		await call("POST", "/api/social/posts", {
			body: { content: "original" },
			key,
			user: alice,
		});
		const res = await call("POST", "/api/social/posts", {
			body: { content: "changed" },
			key,
			user: alice,
		});
		expect(res.status).toBe(409);
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			"IDEMPOTENCY_KEY_REUSED"
		);
	});

	test("concurrent duplicates create exactly one post", async () => {
		const key = randomUUID();
		const body = { content: "double click" };
		const results = await Promise.all(
			Array.from({ length: 4 }, () =>
				call("POST", "/api/social/posts", { body, key, user: bob })
			)
		);
		const statuses = results.map((r) => r.status);
		expect(statuses.filter((s) => s === 201).length).toBeGreaterThanOrEqual(1);
		expect(statuses.every((s) => s === 201 || s === 409)).toBe(true);
		expect(
			await PostModel.countDocuments({ kind: "user", message: "double click" })
		).toBe(1);
	});
});

describe("comments and wall comments", () => {
	test("comment replay + concurrency create one comment", async () => {
		const post = await PostModel.findOne({ message: "replay me" }).lean();
		const path = `/api/social/posts/${post?._id}/comments`;
		const key = randomUUID();
		const body = { content: "first!" };
		const results = await Promise.all(
			Array.from({ length: 3 }, () =>
				call("POST", path, { body, key, user: bob })
			)
		);
		expect(results.some((r) => r.status === 201)).toBe(true);
		const replay = await call("POST", path, { body, key, user: bob });
		expect(replay.status).toBe(201);
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		expect(await CommentModel.countDocuments({ postId: post?._id })).toBe(1);
		expect((await PostModel.findById(post?._id).lean())?.commentCount).toBe(1);
	});

	test("wall comment replay creates one comment", async () => {
		const key = randomUUID();
		const path = `/api/social/profiles/${alice.steamId}/comments`;
		const body = { content: "hi alice" };
		const a = await call("POST", path, { body, key, user: bob });
		const b = await call("POST", path, { body, key, user: bob });
		expect(a.status).toBe(201);
		expect(b.headers.get("idempotent-replayed")).toBe("true");
		expect(await ProfileCommentModel.countDocuments({})).toBe(1);
	});

	test("PUT like is idempotent without a key", async () => {
		const post = await PostModel.findOne({ message: "replay me" }).lean();
		const path = `/api/social/posts/${post?._id}/like`;
		for (const _ of [1, 2]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential replays
			const res = await call("PUT", path, { body: { liked: true }, user: bob });
			expect(res.status).toBe(200);
			expect(((await res.json()) as { likeCount: number }).likeCount).toBe(1);
		}
	});
});

describe("blog views", () => {
	test("GET is pure, POST /view counts once", async () => {
		const created = await call("POST", "/api/social/blog", {
			body: { content: "body", title: "T", visible: true },
			key: randomUUID(),
			user: admin,
		});
		expect(created.status).toBe(201);
		const { id } = (await created.json()) as { id: string };
		for (const _ of [1, 2]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential reads
			await call("GET", `/api/social/blog/${id}`, { user: bob });
		}
		const view = await call("POST", `/api/social/blog/${id}/view`, {
			user: bob,
		});
		expect(((await view.json()) as { viewCount: number }).viewCount).toBe(1);
		const again = await call("POST", `/api/social/blog/${id}/view`, {
			user: bob,
		});
		expect(((await again.json()) as { viewCount: number }).viewCount).toBe(1);
		const detail = await call("GET", `/api/social/blog/${id}`);
		expect(
			((await detail.json()) as { blog: { viewCount: number } }).blog.viewCount
		).toBe(1);
	});

	test("blog create requires admin", async () => {
		const res = await call("POST", "/api/social/blog", {
			body: { content: "x", title: "x" },
			key: randomUUID(),
			user: bob,
		});
		expect(res.status).toBe(403);
	});
});

describe("post page", () => {
	test("a system post without its text fields is not found", async () => {
		const insert = async (payload?: Record<string, unknown>) => {
			const _id = new mongoose.Types.ObjectId();
			await PostModel.collection.insertOne({
				_id,
				createdAt: new Date(),
				deleted: 0,
				kind: "safe_status",
				message: "",
				...(payload ? { payload } : {}),
			});
			return `/api/social/posts/${_id}`;
		};
		expect((await call("GET", await insert())).status).toBe(404);
		expect((await call("GET", await insert({ safeNumber: 0 }))).status).toBe(
			404
		);
		const shown = await call(
			"GET",
			await insert({ potCents: 5000, safeNumber: 7 })
		);
		expect(shown.status).toBe(200);
		const body = (await shown.json()) as {
			post: { event?: { title: string } };
		};
		expect(body.post.event?.title).toBe("The 7th safe currently has $50");
	});
});

describe("profile analysis", () => {
	test("returns buckets for a public profile", async () => {
		const res = await call(
			"GET",
			`/api/social/profiles/${alice.steamId}/analysis?range=day`
		);
		expect(res.status).toBe(200);
		const body = (await res.json()) as { buckets: unknown[] };
		expect(body.buckets.length).toBe(24);
		const sessions = await call(
			"GET",
			`/api/social/profiles/${alice.steamId}/sessions`
		);
		expect(await sessions.json()).toEqual({ items: [], nextCursor: null });
	});
});

describe("profile activity graph", () => {
	const DAY = 86_400_000;
	const path = () => `/api/social/profiles/${alice.steamId}/activity`;

	test("sums play per UTC day inside the 53-week window", async () => {
		const now = Date.now();
		const today = new Date(now).toISOString().slice(0, 10);
		const tenAgo = new Date(now - 10 * DAY).toISOString().slice(0, 10);
		const row = (at: number, sessionTime: number, steamId = alice.steamId) => ({
			createdAt: new Date(at),
			ip: "10.0.0.1:27015",
			sessionTime,
			steamId,
		});
		await db.ServerDisconnectModel.insertMany([
			row(now, 600),
			row(now, 1200),
			row(now - 10 * DAY, 3600),
			// Outside the window, and another player's: neither may show.
			row(now - 400 * DAY, 999),
			row(now, 777, bob.steamId),
		]);
		const res = await call("GET", path());
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			days: { date: string; seconds: number; sessions: number; xp?: number }[];
			from: string;
			to: string;
		};
		expect(body.to).toBe(today);
		// A player with no XP rows (days before XP was recorded): no xp field.
		expect(body.days).toEqual([
			{ date: tenAgo, seconds: 3600, sessions: 1 },
			{ date: today, seconds: 1800, sessions: 2 },
		]);
		const fiveAgo = new Date(now - 5 * DAY).toISOString().slice(0, 10);
		await db.XpDayModel.insertMany([
			{ date: today, steamId: alice.steamId, xp: 420 },
			// XP on a day without a session still gets its own square.
			{ date: fiveAgo, steamId: alice.steamId, xp: 50 },
			{ date: today, steamId: bob.steamId, xp: 9999 },
		]);
		const withXp = (await (await call("GET", path())).json()) as typeof body;
		expect(withXp.days).toEqual([
			{ date: tenAgo, seconds: 3600, sessions: 1 },
			{ date: fiveAgo, seconds: 0, sessions: 0, xp: 50 },
			{ date: today, seconds: 1800, sessions: 2, xp: 420 },
		] as typeof body.days);
		expect((Date.parse(body.to) - Date.parse(body.from)) / DAY).toBe(370);
	});

	test("a private profile's graph is closed to other players", async () => {
		await ProfileModel.updateOne(
			{ steamId: alice.steamId },
			{ $set: { "settings.privateProfile": true } }
		);
		try {
			expect((await call("GET", path(), { user: bob })).status).toBe(403);
			expect((await call("GET", path())).status).toBe(403);
			expect((await call("GET", path(), { user: alice })).status).toBe(200);
		} finally {
			await ProfileModel.updateOne(
				{ steamId: alice.steamId },
				{ $set: { "settings.privateProfile": false } }
			);
		}
	});
});
