// HTTP checks of /api/social/friends (#149): request, accept, decline, cancel
// and remove, who is told and how often, blocks, the privacy setting on every
// list, and `areFriends`.
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { BLOCKED_TEXT, BLOCKING_TEXT } from "@hype/contracts/blocks";
import type { FollowCounts } from "@hype/contracts/follows";
import type {
	FriendListPage,
	FriendStatus,
} from "@hype/contracts/friend-requests";
import {
	FollowModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	RateLimitModel,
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
const { blockRoutes } = await import("./blocks");
const { followRoutes } = await import("./follows");
const { friendRoutes } = await import("./friends");
const { areFriends } = await import("../../services/social/friends");
const { blockRefusal } = await import("../../services/social/block-checks");
const { player } = await import("../../services/farm/test-helpers");

setDefaultTimeout(60_000);

type Player = Awaited<ReturnType<typeof player>>;
type Page = FriendListPage<{ steamId: string }>;
type Method = "DELETE" | "GET" | "POST" | "PUT";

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
app.route("/api/social/blocks", blockRoutes);
app.route("/api/social/follows", followRoutes);
app.route("/api/social/friends", friendRoutes);
app.onError(onError);

function send(
	method: Method,
	path: string,
	user: Player | null,
	extra: { body?: unknown; key?: string | null; role?: string } = {}
) {
	const headers: Record<string, string> = {
		"content-type": "application/json",
	};
	if (user) {
		headers["x-test-user"] = user.id;
	}
	if (extra.role) {
		headers["x-test-role"] = extra.role;
	}
	if (method !== "GET" && extra.key !== null) {
		headers["idempotency-key"] = extra.key ?? crypto.randomUUID();
	}
	return app.request(`/api/social${path}`, {
		body: method === "GET" ? undefined : JSON.stringify(extra.body ?? {}),
		headers,
		method,
	});
}

/** The writes, answered with the state the sender now sees. */
async function act(
	method: Method,
	who: Player,
	target: Player,
	path = ""
): Promise<FriendStatus> {
	const res = await send(method, `/friends/${target.steamId}${path}`, who);
	expect(res.status).toBe(200);
	return (await res.json()) as FriendStatus;
}
const request = (who: Player, target: Player) =>
	act("PUT", who, target, "/request");
const cancel = (who: Player, target: Player) =>
	act("DELETE", who, target, "/request");
const accept = (who: Player, target: Player) =>
	act("POST", who, target, "/accept");
const decline = (who: Player, target: Player) =>
	act("POST", who, target, "/decline");
const remove = (who: Player, target: Player) => act("DELETE", who, target);
const stateOf = async (who: Player, target: Player) =>
	(await act("GET", who, target, "/status")).state;

const follow = async (who: Player, target: Player, following = true) => {
	const res = await send("PUT", `/follows/${target.steamId}`, who, {
		body: { following },
	});
	expect(res.status).toBe(200);
};

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

const requestsOf = async (who: Player, kind: "received" | "sent") => {
	const page = (await (
		await send("GET", `/friends/requests?kind=${kind}`, who)
	).json()) as Page;
	expect(page.total).toBe(page.items.length);
	return page.items.map((row) => row.player.steamId);
};

const notices = (from: Player, to: Player, type: string) =>
	NotificationModel.countDocuments({
		recipientId: to.userId,
		senderId: from.userId,
		type,
	});
const REQUEST = "social.friend_request";
const ACCEPT = "social.friend_accept";

const setAudience = (who: Player, friendsList: string) =>
	ProfileModel.updateOne(
		{ userId: who.userId },
		{ $set: { "settings.friendsList": friendsList } }
	);

/** Lets the 30 days of a pair's windows pass. */
const passWindows = () =>
	RateLimitModel.deleteMany({ key: { $regex: "^social\\.friend\\.\\w+:" } });

const pair = () => Promise.all([player(), player()]);

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
	await Promise.all([FollowModel.init(), RateLimitModel.init()]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("a friend request", () => {
	test("is a follow that asks, and accepting it follows back", async () => {
		const [ana, ben] = await pair();
		expect(await request(ana, ben)).toMatchObject({
			followedBy: false,
			following: true,
			state: "sent",
		});
		expect(await stateOf(ben, ana)).toBe("received");
		expect(await requestsOf(ben, "received")).toEqual([ana.steamId]);
		expect(await requestsOf(ana, "sent")).toEqual([ben.steamId]);
		expect(await notices(ana, ben, REQUEST)).toBe(1);
		// The request says it all: no "followed you" beside it.
		expect(await notices(ana, ben, "social.follow")).toBe(0);

		const accepted = await accept(ben, ana);
		expect(accepted.state).toBe("friends");
		expect(accepted.mutualSince).not.toBeNull();
		expect(await notices(ben, ana, ACCEPT)).toBe(1);
		expect(await notices(ben, ana, "social.follow")).toBe(0);
		expect(await areFriends(ana.userId, ben.userId)).toBe(true);
		expect(await requestsOf(ben, "received")).toEqual([]);
		expect(await requestsOf(ana, "sent")).toEqual([]);
		// Accepting again changes nothing and tells nobody.
		expect((await accept(ben, ana)).state).toBe("friends");
		expect(await notices(ben, ana, ACCEPT)).toBe(1);
	});

	test("a plain follow is not a request, and following back accepts one", async () => {
		const [ana, ben] = await pair();
		await follow(ana, ben);
		expect(await stateOf(ben, ana)).toBe("none");
		const res = await send("POST", `/friends/${ana.steamId}/accept`, ben);
		expect(res.status).toBe(409);
		expect(await codeOf(res)).toBe("NO_FRIEND_REQUEST");
		// The follow already there becomes the request.
		expect((await request(ana, ben)).state).toBe("sent");
		await follow(ben, ana);
		expect(await stateOf(ana, ben)).toBe("friends");
		expect(await notices(ben, ana, ACCEPT)).toBe(1);
	});

	test("to someone who follows you, or asked you, makes you friends at once", async () => {
		const [ana, ben] = await pair();
		await follow(ben, ana);
		expect((await request(ana, ben)).state).toBe("friends");
		expect(await notices(ana, ben, REQUEST)).toBe(0);

		const [cat, dan] = await pair();
		await request(cat, dan);
		expect((await request(dan, cat)).state).toBe("friends");
		expect(await notices(dan, cat, ACCEPT)).toBe(1);
		expect(await requestsOf(dan, "received")).toEqual([]);
	});

	test("repeating request and cancel, or unfollow, sends one notification", async () => {
		const [ana, ben] = await pair();
		await request(ana, ben);
		await request(ana, ben);
		expect(await cancel(ana, ben)).toMatchObject({
			following: true,
			state: "none",
		});
		expect(await stateOf(ben, ana)).toBe("none");
		await request(ana, ben);
		await follow(ana, ben, false);
		expect(await stateOf(ben, ana)).toBe("none");
		await request(ana, ben);
		expect(await stateOf(ben, ana)).toBe("received");
		expect(await notices(ana, ben, REQUEST)).toBe(1);
	});

	test("signed out, to yourself and to nobody is refused", async () => {
		const ana = await player();
		const path = `/friends/${ana.steamId}`;
		expect((await send("PUT", `${path}/request`, null)).status).toBe(401);
		expect((await send("GET", `${path}/status`, null)).status).toBe(401);
		expect((await send("GET", "/friends/requests", null)).status).toBe(401);
		const self = await send("PUT", `${path}/request`, ana);
		expect(self.status).toBe(400);
		expect(await codeOf(self)).toBe("CANNOT_FRIEND_SELF");
		const nobody = await send("PUT", "/friends/76561190000000000/request", ana);
		expect(await codeOf(nobody)).toBe("PLAYER_NOT_FOUND");
	});

	test("every write asks for an Idempotency-Key", async () => {
		const [ana, ben] = await pair();
		const path = `/friends/${ben.steamId}`;
		const writes: [Method, string][] = [
			["PUT", "/request"],
			["DELETE", "/request"],
			["POST", "/accept"],
			["POST", "/decline"],
			["DELETE", ""],
		];
		const codes = await Promise.all(
			writes.map(async ([method, end]) =>
				codeOf(await send(method, `${path}${end}`, ana, { key: null }))
			)
		);
		expect(new Set(codes)).toEqual(new Set(["IDEMPOTENCY_KEY_REQUIRED"]));
	});
});

describe("decline and remove", () => {
	test("a decline is silent, and a new request stays hidden for 30 days", async () => {
		const [ana, ben] = await pair();
		await request(ana, ben);
		expect(await decline(ben, ana)).toMatchObject({
			followedBy: true,
			state: "none",
		});
		expect(await requestsOf(ben, "received")).toEqual([]);
		// The sender cannot tell.
		expect(await stateOf(ana, ben)).toBe("sent");
		expect(await requestsOf(ana, "sent")).toEqual([ben.steamId]);
		expect(
			await NotificationModel.countDocuments({ recipientId: ana.userId })
		).toBe(0);
		// Asking again, also after an unfollow, reaches nobody.
		await cancel(ana, ben);
		await request(ana, ben);
		await follow(ana, ben, false);
		expect((await request(ana, ben)).state).toBe("sent");
		expect(await requestsOf(ben, "received")).toEqual([]);
		expect(await notices(ana, ben, REQUEST)).toBe(1);
		// After the 30 days a new request shows and is told once more.
		await passWindows();
		await cancel(ana, ben);
		await request(ana, ben);
		expect(await requestsOf(ben, "received")).toEqual([ana.steamId]);
		expect(await notices(ana, ben, REQUEST)).toBe(2);
	});

	test("the player who declined can still follow back later", async () => {
		const [ana, ben] = await pair();
		await request(ana, ben);
		await decline(ben, ana);
		await follow(ben, ana);
		expect(await stateOf(ana, ben)).toBe("friends");
	});

	test("removing ends your follow only, tells nobody, and is safe to repeat", async () => {
		const [ana, ben] = await pair();
		await request(ana, ben);
		await accept(ben, ana);
		const before = await NotificationModel.countDocuments({
			recipientId: ben.userId,
		});
		expect(await remove(ana, ben)).toMatchObject({
			followedBy: true,
			following: false,
			state: "none",
		});
		expect(await areFriends(ana.userId, ben.userId)).toBe(false);
		expect(
			await NotificationModel.countDocuments({ recipientId: ben.userId })
		).toBe(before);
		// ben is no longer a friend: a late "remove" leaves his follow alone.
		expect((await remove(ben, ana)).following).toBe(true);
	});
});

test("an answered request is read in the bell, an open one is not (#4453)", async () => {
	const [[ana, ben], [cat, dan], [eve, fay]] = await Promise.all([
		pair(),
		pair(),
		pair(),
	]);
	await Promise.all([ana, cat, dan, eve, fay].map((one) => request(one, ben)));
	await accept(ben, cat);
	await decline(ben, dan);
	await request(ben, eve);
	await follow(ben, fay);
	const unread = await NotificationModel.distinct("senderId", {
		read: false,
		recipientId: ben.userId,
		type: REQUEST,
	});
	expect(unread.map(String)).toEqual([String(ana.userId)]);
});

describe("blocks", () => {
	const block = async (who: Player, target: Player, blocked = true) => {
		const res = await send("PUT", `/blocks/${target.steamId}`, who, {
			body: { blocked },
		});
		expect(res.status).toBe(200);
	};

	test("a block ends the friendship and stops requests both ways", async () => {
		const [ana, ben] = await pair();
		await request(ana, ben);
		await accept(ben, ana);
		await block(ana, ben);
		expect(await areFriends(ana.userId, ben.userId)).toBe(false);
		expect(await stateOf(ben, ana)).toBe("none");
		const refused = await Promise.all([
			send("PUT", `/friends/${ana.steamId}/request`, ben),
			send("PUT", `/friends/${ben.steamId}/request`, ana),
		]);
		expect(refused.map((res) => res.status)).toEqual([403, 403]);
		expect(await Promise.all(refused.map(codeOf))).toEqual([
			"BLOCKED",
			"BLOCKED",
		]);
		// Each is told whose block it is, their own first (#4422).
		expect(await blockRefusal(ben.userId, ana.userId)).toBe(BLOCKED_TEXT);
		expect(await blockRefusal(ana.userId, ben.userId)).toBe(BLOCKING_TEXT);
		await block(ben, ana);
		expect(await blockRefusal(ben.userId, ana.userId)).toBe(BLOCKING_TEXT);
		await block(ben, ana, false);
		// Unblocking brings nothing back.
		await block(ana, ben, false);
		expect(await stateOf(ana, ben)).toBe("none");
	});

	test("a block takes an open request away, so it cannot be accepted", async () => {
		const [ana, ben] = await pair();
		await request(ana, ben);
		await block(ben, ana);
		expect(await requestsOf(ben, "received")).toEqual([]);
		const res = await send("POST", `/friends/${ana.steamId}/accept`, ben);
		expect(await codeOf(res)).toBe("BLOCKED");
	});

	test("areFriends says no across a block even with both follows there", async () => {
		const [ana, ben] = await pair();
		await block(ana, ben);
		await FollowModel.create([
			{ followeeId: ana.userId, followerId: ben.userId },
			{ followeeId: ben.userId, followerId: ana.userId },
		]);
		expect(await areFriends(ana.userId, ben.userId)).toBe(false);
		expect(await areFriends(ana.userId, ana.userId)).toBe(false);
	});
});

describe("the friends list and who may see it", () => {
	let ana: Player;
	let ben: Player;
	let cat: Player;
	let stranger: Player;

	beforeAll(async () => {
		[ana, ben, cat, stranger] = await Promise.all([
			player(),
			player(),
			player(),
			player(),
		]);
		await request(ana, ben);
		await accept(ben, ana);
		await request(cat, ana);
		await accept(ana, cat);
		// One way only: not a friend.
		await follow(stranger, ana);
	});

	const statuses = (viewer: Player | null, role?: string) =>
		Promise.all(
			[
				`/friends/${ana.steamId}`,
				`/follows/${ana.steamId}/followers`,
				`/follows/${ana.steamId}/following`,
			].map(async (path) => (await send("GET", path, viewer, { role })).status)
		);
	const countsFor = async (viewer: Player | null) =>
		(await (
			await send("GET", `/follows/${ana.steamId}/counts`, viewer)
		).json()) as FollowCounts;

	test("pages newest friendship first, and is open to everyone by default", async () => {
		const first = (await (
			await send("GET", `/friends/${ana.steamId}?limit=1`, null)
		).json()) as Page;
		expect(first.total).toBe(2);
		expect(first.items.map((row) => row.player.steamId)).toEqual([cat.steamId]);
		const second = (await (
			await send(
				"GET",
				`/friends/${ana.steamId}?limit=1&cursor=${encodeURIComponent(first.nextCursor ?? "")}`,
				null
			)
		).json()) as Page;
		expect(second.items.map((row) => row.player.steamId)).toEqual([
			ben.steamId,
		]);
		expect(second.nextCursor).toBeNull();
		expect((await countsFor(null)).friends).toBe(2);
		const broken = await send("GET", `/friends/${ana.steamId}?cursor=x`, null);
		expect(await codeOf(broken)).toBe("INVALID_CURSOR");
	});

	test("Friends only: friends, the owner and staff; all three lists close", async () => {
		await setAudience(ana, "friends");
		expect(await statuses(null)).toEqual([403, 403, 403]);
		expect(await statuses(stranger)).toEqual([403, 403, 403]);
		expect(await statuses(ben)).toEqual([200, 200, 200]);
		expect(await statuses(ana)).toEqual([200, 200, 200]);
		expect(await statuses(stranger, "mod")).toEqual([200, 200, 200]);
		// The number of friends is hidden with the list; the others stay public.
		expect(await countsFor(stranger)).toMatchObject({
			followers: 3,
			following: 2,
			friends: null,
		});
		expect((await countsFor(ben)).friends).toBe(2);
	});

	test("Only me: not even friends", async () => {
		await setAudience(ana, "private");
		expect(await statuses(ben)).toEqual([403, 403, 403]);
		expect(await statuses(ana)).toEqual([200, 200, 200]);
	});

	test("a private profile hides them whatever the choice says", async () => {
		await setAudience(ana, "everyone");
		await ProfileModel.updateOne(
			{ userId: ana.userId },
			{ $set: { "settings.privateProfile": true } }
		);
		expect(await statuses(ben)).toEqual([403, 403, 403]);
		expect((await countsFor(ben)).friends).toBeNull();
		expect(await statuses(ana)).toEqual([200, 200, 200]);
	});
});
