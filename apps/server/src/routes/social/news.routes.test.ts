// HTTP checks of the news bot routes: who may call what (admin+ for feeds,
// signed in for mute and choices), the fetch guard behind the admin routes,
// picture upload and serving, and the audit lines. The success path of
// adding a feed needs a reachable https source and is covered by
// services/social/news/news.test.ts with a local feed server.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";

import { resetTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";

const MEDIA_URL_RE = /^\/api\/social\/news\/media\/[a-f0-9]{24}$/u;

const TESTED_FEED_LOG_RE = /tested news feed/u;

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const db = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");

const {
	mongoose,
	NewsBotModel,
	NewsFeedLogModel,
	PostModel,
	ProfileModel,
	ServerLogModel,
} = db;
const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
	id: string;
}

async function makeUser(role: string, n: number): Promise<TestUser> {
	const ctx = await auth.$context;
	const steamId = `765611980001${String(10_000 + n)}`;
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
	};
}

/** The error envelope every refused request answers with. */
interface ErrorBody {
	error: { code: string };
}

const call = (
	method: string,
	path: string,
	opts: { body?: unknown; user?: TestUser } = {}
) => {
	const headers: Record<string, string> = { origin: ORIGIN };
	if (opts.user) {
		headers.cookie = opts.user.cookie;
	}
	if (method !== "GET") {
		headers["idempotency-key"] = randomUUID();
	}
	let body: RequestInit["body"];
	if (opts.body instanceof FormData) {
		({ body } = opts);
	} else if (opts.body !== undefined) {
		headers["content-type"] = "application/json";
		body = JSON.stringify(opts.body);
	}
	return app.request(path, { body, headers, method });
};

const PNG = Uint8Array.from([
	0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
]);
const SVG = new TextEncoder().encode(
	'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
);
const upload = (bytes: Uint8Array, type: string) => {
	const form = new FormData();
	form.set("file", new File([bytes], "p", { type }));
	return form;
};

let player: TestUser;
let mod: TestUser;
let admin: TestUser;
let botId = "";

beforeAll(async () => {
	await resetTestDatabase();
	[player, mod, admin] = await Promise.all([
		makeUser("user", 1),
		makeUser("mod", 2),
		makeUser("admin", 3),
	]);
	const bot = await NewsBotModel.create({
		name: "Patch Notes",
		slug: "patch-notes",
	});
	botId = String(bot._id);
	await PostModel.create({
		botId: bot._id,
		kind: "news",
		payload: {
			excerpt: "x",
			link: "https://example.com/1",
			picture: null,
			publishedAt: new Date().toISOString(),
			title: "Headline",
		},
	});
}, 60_000);

afterAll(async () => {
	await mongoose.disconnect();
});

describe("admin feeds: admin+ only", () => {
	test.each([
		["GET", "/api/admin/feeds", undefined],
		["POST", "/api/admin/feeds/test", { url: "https://example.com/feed" }],
		[
			"POST",
			"/api/admin/feeds",
			{
				dailyCap: 6,
				intervalMinutes: 30,
				name: "Feed",
				picture: null,
				url: "https://example.com/feed",
			},
		],
		["PATCH", `/api/admin/feeds/${"a".repeat(24)}`, { paused: true }],
		["DELETE", `/api/admin/feeds/${"a".repeat(24)}`, { removePosts: false }],
	])(
		"%s %s: 401 signed out, 403 for a player and a mod",
		async (method, path, body) => {
			expect((await call(method, path, { body })).status).toBe(401);
			expect((await call(method, path, { body, user: player })).status).toBe(
				403
			);
			expect((await call(method, path, { body, user: mod })).status).toBe(403);
		}
	);

	test("the list answers for an admin", async () => {
		const res = await call("GET", "/api/admin/feeds", { user: admin });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ feeds: [], log: [] });
	});

	test("the test refuses inside addresses, answers in plain words, and is logged", async () => {
		for (const [url, code] of [
			["https://127.0.0.1/feed", "PRIVATE_ADDRESS"],
			["https://169.254.169.254/latest/meta-data/", "PRIVATE_ADDRESS"],
			["http://example.com/feed", "BAD_ADDRESS"],
			["https://titan.tf/api/social/rss/activity", "BAD_ADDRESS"],
			["file:///etc/passwd", "BAD_ADDRESS"],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: the rate limit counts calls in order
			const res = await call("POST", "/api/admin/feeds/test", {
				body: { url },
				user: admin,
			});
			expect(res.status).toBe(200);
			expect(await res.json()).toMatchObject({ code, ok: false });
		}
		expect(await NewsFeedLogModel.countDocuments({ action: "test" })).toBe(5);
		expect(
			await ServerLogModel.countDocuments({ message: TESTED_FEED_LOG_RE })
		).toBe(5);
	});

	test("adding a feed with an inside address is refused before anything is saved", async () => {
		const res = await call("POST", "/api/admin/feeds", {
			body: {
				dailyCap: 6,
				intervalMinutes: 30,
				name: "Inside",
				picture: null,
				url: "https://10.0.0.5/rss",
			},
			user: admin,
		});
		expect(res.status).toBe(422);
		expect(((await res.json()) as ErrorBody).error.code).toBe(
			"PRIVATE_ADDRESS"
		);
		expect(await NewsBotModel.countDocuments({ name: "Inside" })).toBe(0);
	});

	test("a draft out of bounds or with an outside picture is refused", async () => {
		const bad = {
			dailyCap: 99,
			intervalMinutes: 5,
			name: "x",
			picture: null,
			url: "https://example.com/rss",
		};
		expect(
			(await call("POST", "/api/admin/feeds", { body: bad, user: admin }))
				.status
		).toBe(400);
		const hotlink = {
			...bad,
			dailyCap: 6,
			intervalMinutes: 30,
			name: "Hotlink",
			picture: "https://evil.example/p.png",
		};
		const res = await call("POST", "/api/admin/feeds", {
			body: hotlink,
			user: admin,
		});
		expect(res.status).toBe(422);
		expect(((await res.json()) as ErrorBody).error.code).toBe("BAD_ADDRESS");
	});

	test("pictures: PNG stored and served as an image; SVG and other bytes refused", async () => {
		const res = await call("POST", "/api/admin/feeds/picture", {
			body: upload(PNG, "image/png"),
			user: admin,
		});
		expect(res.status).toBe(201);
		const { url } = (await res.json()) as { url: string };
		expect(url).toMatch(MEDIA_URL_RE);
		const served = await call("GET", url);
		expect(served.status).toBe(200);
		expect(served.headers.get("content-type")).toBe("image/png");
		expect(served.headers.get("x-content-type-options")).toBe("nosniff");
		expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG);
		const svg = await call("POST", "/api/admin/feeds/picture", {
			body: upload(SVG, "image/png"),
			user: admin,
		});
		expect(svg.status).toBe(422);
		const big = await call("POST", "/api/admin/feeds/picture", {
			body: upload(new Uint8Array(300 * 1024).fill(1), "image/png"),
			user: admin,
		});
		expect([413, 422]).toContain(big.status);
		expect(
			(
				await call("POST", "/api/admin/feeds/picture", {
					body: upload(PNG, "image/png"),
					user: player,
				})
			).status
		).toBe(403);
		expect(
			(await call("GET", `/api/social/news/media/${"b".repeat(24)}`)).status
		).toBe(404);
	});
});

describe("player routes", () => {
	test("choices and mute need a sign-in", async () => {
		expect((await call("GET", "/api/social/news/prefs")).status).toBe(401);
		expect(
			(
				await call("PATCH", "/api/social/news/prefs", {
					body: { hideAll: true },
				})
			).status
		).toBe(401);
		expect(
			(
				await call("PUT", `/api/social/bots/${botId}/mute`, {
					body: { muted: true },
				})
			).status
		).toBe(401);
	});

	test("mute, hide all and the feed scopes", async () => {
		const scope = async (s: string) =>
			(
				(await (
					await call("GET", `/api/social/feed?scope=${s}`, { user: player })
				).json()) as { items: unknown[] }
			).items.length;
		expect(await scope("news")).toBe(1);
		const muted = await call("PUT", `/api/social/bots/${botId}/mute`, {
			body: { muted: true },
			user: player,
		});
		expect(await muted.json()).toEqual({ muted: true });
		const prefs = await (
			await call("GET", "/api/social/news/prefs", { user: player })
		).json();
		expect(prefs).toEqual({
			hideAll: false,
			muted: [
				{ id: botId, name: "Patch Notes", picture: null, slug: "patch-notes" },
			],
		});
		expect(await scope("news")).toBe(0);
		expect(await scope("news").then(() => scope("all"))).toBe(0);
		await call("PUT", `/api/social/bots/${botId}/mute`, {
			body: { muted: false },
			user: player,
		});
		const hidden = await call("PATCH", "/api/social/news/prefs", {
			body: { hideAll: true },
			user: player,
		});
		expect(await hidden.json()).toMatchObject({ hideAll: true });
		expect(await scope("news")).toBe(0);
		expect((await call("GET", "/api/social/feed?scope=bogus")).status).toBe(
			400
		);
	});

	test("bot profile: public, 404 for an unknown slug", async () => {
		const res = await call("GET", "/api/social/bots/patch-notes");
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			bot: { slug: "patch-notes" },
			canManage: false,
			postCount: 1,
			status: "ended",
		});
		const staff = (await (
			await call("GET", "/api/social/bots/patch-notes", { user: admin })
		).json()) as { canManage: boolean };
		expect(staff.canManage).toBe(true);
		expect((await call("GET", "/api/social/bots/nobody")).status).toBe(404);
		expect(
			(
				await call("PUT", `/api/social/bots/${"c".repeat(24)}/mute`, {
					body: { muted: true },
					user: player,
				})
			).status
		).toBe(404);
	});
});
