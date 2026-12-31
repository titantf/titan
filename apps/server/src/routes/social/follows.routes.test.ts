// HTTP checks of /api/social/follows and the Following feed scope: follow and
// unfollow, "Follows you", counts, the two lists (privacy included), the
// "followed you" notification, what the Following feed shows, and the limit.
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	FOLLOW_MAX,
	type FollowCounts,
	type FollowListPage,
	type FollowStatus,
} from "@hype/contracts/follows";
import {
	FollowModel,
	mongoose,
	NotificationModel,
	PostModel,
	ProfileModel,
} from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../../lib/http");
const { feedRoutes } = await import("./feed");
const { followRoutes } = await import("./follows");
const { player } = await import("../../services/farm/test-helpers");

setDefaultTimeout(60_000);

type Player = Awaited<ReturnType<typeof player>>;
type Row = FollowListPage<{ steamId: string }>;

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	c.set(
		"user",
		id
			? ({
					id,
					role: c.req.header("x-test-role") ?? "user",
				} as unknown as NonNullable<AppEnv["Variables"]["user"]>)
			: null
	);
	await next();
});
app.route("/api/social", feedRoutes);
app.route("/api/social/follows", followRoutes);
app.onError(onError);

function send(
	method: "GET" | "PUT",
	path: string,
	user: Player | null,
	body?: unknown,
	role?: string
) {
	const headers: Record<string, string> = {
		"content-type": "application/json",
	};
	if (user) {
		headers["x-test-user"] = user.id;
	}
	if (role) {
		headers["x-test-role"] = role;
	}
	return app.request(path, {
		body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
		headers,
		method,
	});
}

const follow = async (who: Player, target: Player, following = true) =>
	(await (
		await send("PUT", `/api/social/follows/${target.steamId}`, who, {
			following,
		})
	).json()) as FollowStatus;

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

const feedAuthors = async (viewer: Player | null, query = "scope=following") =>
	(
		(await (await send("GET", `/api/social/feed?${query}`, viewer)).json()) as {
			items: { author: { steamId: string } | null }[];
		}
	).items.map((post) => post.author?.steamId ?? null);

let ana: Player;
let ben: Player;
let cat: Player;
let dan: Player;

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
	await FollowModel.init();
	[ana, ben, cat, dan] = await Promise.all([
		player(),
		player(),
		player(),
		player(),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("follow and unfollow", () => {
	test("signed out cannot read a follow state or follow", async () => {
		const path = `/api/social/follows/${ben.steamId}`;
		expect((await send("GET", path, null)).status).toBe(401);
		expect((await send("PUT", path, null, { following: true })).status).toBe(
			401
		);
	});

	test("you cannot follow yourself, and an unknown player is 404", async () => {
		const self = await send("PUT", `/api/social/follows/${ana.steamId}`, ana, {
			following: true,
		});
		expect(self.status).toBe(400);
		expect(await codeOf(self)).toBe("CANNOT_FOLLOW_SELF");
		const none = await send(
			"PUT",
			"/api/social/follows/76561190000000000",
			ana,
			{
				following: true,
			}
		);
		expect(none.status).toBe(404);
		expect(await codeOf(none)).toBe("PLAYER_NOT_FOUND");
	});

	test("a follow is one way: they see 'follows you', you see 'following'", async () => {
		expect(await follow(ana, ben)).toMatchObject({
			followedBy: false,
			following: true,
			mutualSince: null,
		});
		const seenByBen = (await (
			await send("GET", `/api/social/follows/${ana.steamId}`, ben)
		).json()) as FollowStatus;
		expect(seenByBen).toMatchObject({ followedBy: true, following: false });
	});

	test("following twice keeps one follow, and unfollowing removes it", async () => {
		await follow(ana, ben);
		expect(
			await FollowModel.countDocuments({
				followeeId: ben.userId,
				followerId: ana.userId,
			})
		).toBe(1);
		expect((await follow(ana, ben, false)).following).toBe(false);
		// Unfollowing again is not an error.
		expect((await follow(ana, ben, false)).following).toBe(false);
		expect(await FollowModel.countDocuments({ followerId: ana.userId })).toBe(
			0
		);
		await follow(ana, ben);
	});

	test("following back makes it mutual for both", async () => {
		const back = await follow(ben, ana);
		expect(back.followedBy).toBe(true);
		expect(back.following).toBe(true);
		expect(back.mutualSince).not.toBeNull();
	});

	test("the bell for new posts is off until asked for, and goes with the follow", async () => {
		const eve = await player();
		const path = `/api/social/follows/${dan.steamId}`;
		const put = async (body: unknown) =>
			(await (await send("PUT", path, eve, body)).json()) as FollowStatus;
		expect((await follow(eve, dan)).notifyPosts).toBe(false);
		expect(
			(await put({ following: true, notifyPosts: true })).notifyPosts
		).toBe(true);
		// A client that does not know the bell leaves it as it is.
		expect((await follow(eve, dan)).notifyPosts).toBe(true);
		const read = await send("GET", path, eve);
		expect(((await read.json()) as FollowStatus).notifyPosts).toBe(true);
		expect(
			(await put({ following: true, notifyPosts: false })).notifyPosts
		).toBe(false);
		// Following and the bell in one go, then an unfollow.
		await put({ following: true, notifyPosts: true });
		expect(await put({ following: false, notifyPosts: true })).toMatchObject({
			following: false,
			notifyPosts: false,
		});
		expect((await follow(eve, dan)).notifyPosts).toBe(false);
		await follow(eve, dan, false);
	});
});

describe("the 'followed you' notification", () => {
	test("tells the followed player once, however often they are re-followed", async () => {
		const notices = () =>
			NotificationModel.find({
				recipientId: cat.userId,
				type: "social.follow",
			}).lean();
		await follow(dan, cat);
		await follow(dan, cat, false);
		await follow(dan, cat);
		const rows = await notices();
		expect(rows).toHaveLength(1);
		expect(String(rows[0]?.senderId)).toBe(dan.id);
		expect(rows[0]?.payload).toMatchObject({ href: `/u/${dan.steamId}` });
		// Unfollowing tells nobody.
		await follow(dan, cat, false);
		expect(await notices()).toHaveLength(1);
		await follow(dan, cat);
	});
});

describe("counts and lists", () => {
	test("counts are public", async () => {
		// ana <-> ben, dan -> cat so far. cat follows ana too.
		await follow(cat, ana);
		const counts = (await (
			await send("GET", `/api/social/follows/${ana.steamId}/counts`, null)
		).json()) as FollowCounts;
		expect(counts).toEqual({
			followers: 2,
			following: 1,
			friends: 1,
			steamId: ana.steamId,
		});
	});

	test("followers come newest first and say who follows the viewer", async () => {
		const page = (await (
			await send("GET", `/api/social/follows/${ana.steamId}/followers`, ben)
		).json()) as Row;
		expect(page.items.map((row) => row.player.steamId)).toEqual([
			cat.steamId,
			ben.steamId,
		]);
		// ben looks: cat neither follows him nor is followed by him.
		expect(page.items[0]).toMatchObject({
			followsYou: false,
			following: false,
		});
		const forAna = (await (
			await send("GET", `/api/social/follows/${ana.steamId}/followers`, ana)
		).json()) as Row;
		const benRow = forAna.items.find(
			(row) => row.player.steamId === ben.steamId
		);
		expect(benRow).toMatchObject({ followsYou: true, following: true });
		const catRow = forAna.items.find(
			(row) => row.player.steamId === cat.steamId
		);
		expect(catRow).toMatchObject({ followsYou: true, following: false });
	});

	test("the following list pages with a cursor", async () => {
		await follow(ana, cat);
		await follow(ana, dan);
		const first = (await (
			await send(
				"GET",
				`/api/social/follows/${ana.steamId}/following?limit=2`,
				null
			)
		).json()) as Row;
		expect(first.items).toHaveLength(2);
		expect(first.nextCursor).not.toBeNull();
		const second = (await (
			await send(
				"GET",
				`/api/social/follows/${ana.steamId}/following?limit=2&cursor=${encodeURIComponent(first.nextCursor ?? "")}`,
				null
			)
		).json()) as Row;
		const all = [...first.items, ...second.items].map(
			(row) => row.player.steamId
		);
		expect(all).toEqual([dan.steamId, cat.steamId, ben.steamId]);
		expect(second.nextCursor).toBeNull();
		// Signed out, nobody "follows you".
		expect(first.items.every((row) => !(row.followsYou || row.following))).toBe(
			true
		);
		await follow(ana, cat, false);
		await follow(ana, dan, false);
	});

	test("a private profile's lists are for its owner and staff only", async () => {
		await ProfileModel.updateOne(
			{ userId: cat.userId },
			{ $set: { "settings.privateProfile": true } }
		);
		const path = `/api/social/follows/${cat.steamId}/followers`;
		expect((await send("GET", path, null)).status).toBe(403);
		expect((await send("GET", path, ben)).status).toBe(403);
		expect((await send("GET", path, cat)).status).toBe(200);
		expect((await send("GET", path, ben, undefined, "mod")).status).toBe(200);
		// The counts stay public.
		expect(
			(await send("GET", `/api/social/follows/${cat.steamId}/counts`, null))
				.status
		).toBe(200);
		await ProfileModel.updateOne(
			{ userId: cat.userId },
			{ $set: { "settings.privateProfile": false } }
		);
	});

	test("an unknown list is 404", async () => {
		expect(
			(await send("GET", `/api/social/follows/${ana.steamId}/friends`, ana))
				.status
		).toBe(404);
	});
});

describe("the Following feed", () => {
	beforeAll(async () => {
		const base = Date.now();
		const post = (who: Player, minutesAgo: number) =>
			PostModel.create({
				authorId: who.userId,
				authorSteamId: who.steamId,
				createdAt: new Date(base - minutesAgo * 60_000),
				kind: "user",
				message: `post by ${who.steamId}`,
			});
		// ana follows ben only; cat and dan are strangers to her feed.
		await post(ana, 4);
		await post(ben, 3);
		await post(cat, 2);
		await post(dan, 1);
	});

	test("shows your own posts and those of the players you follow", async () => {
		expect(await feedAuthors(ana)).toEqual([ben.steamId, ana.steamId]);
	});

	test("the main feed still shows everyone", async () => {
		expect(await feedAuthors(ana, "scope=all")).toEqual([
			dan.steamId,
			cat.steamId,
			ben.steamId,
			ana.steamId,
		]);
	});

	test("is empty when signed out", async () => {
		expect(await feedAuthors(null)).toEqual([]);
	});

	test("a new follow adds their posts, an unfollow removes them", async () => {
		await follow(ana, dan);
		expect(await feedAuthors(ana)).toEqual([
			dan.steamId,
			ben.steamId,
			ana.steamId,
		]);
		await follow(ana, dan, false);
		expect(await feedAuthors(ana)).toEqual([ben.steamId, ana.steamId]);
	});

	test("polling for newer posts keeps to the followed players", async () => {
		const oldest = await PostModel.findOne({ authorId: ana.userId }).lean();
		expect(
			await feedAuthors(ana, `scope=following&after=${oldest?._id}`)
		).toEqual([ben.steamId]);
	});

	test("a profile timeline ignores the scope", async () => {
		expect(
			await feedAuthors(ana, `scope=following&author=${cat.steamId}`)
		).toEqual([cat.steamId]);
	});
});

describe("the follow limit", () => {
	test("refuses a follow past the limit and keeps the count at the limit", async () => {
		const eve = await player();
		const strangers = Array.from({ length: FOLLOW_MAX }, () => ({
			followeeId: new mongoose.Types.ObjectId(),
			followerId: eve.userId,
		}));
		await FollowModel.insertMany(strangers);
		const res = await send("PUT", `/api/social/follows/${ana.steamId}`, eve, {
			following: true,
		});
		expect(res.status).toBe(409);
		expect(await codeOf(res)).toBe("FOLLOW_LIMIT");
		expect(await FollowModel.countDocuments({ followerId: eve.userId })).toBe(
			FOLLOW_MAX
		);
		// One place free again: the follow goes through.
		await FollowModel.deleteOne(strangers[0]);
		expect((await follow(eve, ana)).following).toBe(true);
	});

	test("follows sent at the same moment cannot pass the limit together", async () => {
		const fay = await player();
		await FollowModel.insertMany(
			Array.from({ length: FOLLOW_MAX - 1 }, () => ({
				followeeId: new mongoose.Types.ObjectId(),
				followerId: fay.userId,
			}))
		);
		const statuses = await Promise.all(
			[ana, ben, cat, dan].map(
				async (target) =>
					(
						await send("PUT", `/api/social/follows/${target.steamId}`, fay, {
							following: true,
						})
					).status
			)
		);
		expect(statuses.filter((status) => status === 200).length).toBeLessThan(2);
		expect(
			await FollowModel.countDocuments({ followerId: fay.userId })
		).toBeLessThanOrEqual(FOLLOW_MAX);
	});
});
