// HTTP checks of /api/social/messages (#249): who can read a conversation,
// who can write to whom, sending once, paging, unread counts, the bell and
// the limits.
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import type {
	Conversation,
	ConversationPage,
	PrivateMessage,
	PrivateMessageAudience,
} from "@hype/contracts/private-messages";
import {
	ConversationModel,
	FollowModel,
	mongoose,
	NotificationModel,
	PrivateMessageModel,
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
const { messageRoutes } = await import("./messages");
const { NEW_CONVERSATIONS_PER_HOUR } = await import(
	"@hype/contracts/private-messages"
);
const { sendPrivateMessage } = await import(
	"../../services/social/messages/send"
);
const { newMessages } = await import("../../services/social/messages/unread");
const { runLateBells } = await import("../../services/social/late-bell");
const { player } = await import("../../services/farm/test-helpers");

setDefaultTimeout(60_000);

type Player = Awaited<ReturnType<typeof player>>;
interface Card {
	steamId: string;
}
type Method = "GET" | "POST" | "PUT";

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	c.set(
		"user",
		id
			? ({
					banned: c.req.header("x-test-banned") === "1",
					id,
					role: c.req.header("x-test-role") ?? "user",
				} as unknown as NonNullable<AppEnv["Variables"]["user"]>)
			: null
	);
	await next();
});
app.route("/api/social/blocks", blockRoutes);
app.route("/api/social/messages", messageRoutes);
app.onError(onError);

function send(
	method: Method,
	path: string,
	user: Player | null,
	extra: {
		banned?: boolean;
		body?: unknown;
		key?: string | null;
		role?: string;
	} = {}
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
	if (extra.banned) {
		headers["x-test-banned"] = "1";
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

const write = (from: Player, to: Player, text: string, key?: string) =>
	send("POST", `/messages/${to.steamId}`, from, { body: { text }, key });

async function written(from: Player, to: Player, text: string) {
	const res = await write(from, to, text);
	expect(res.status).toBe(200);
	return (await res.json()) as PrivateMessage;
}

async function read(who: Player, other: Player, query = "", role?: string) {
	const res = await send("GET", `/messages/${other.steamId}${query}`, who, {
		role,
	});
	expect(res.status).toBe(200);
	return (await res.json()) as Conversation<Card>;
}

async function inbox(who: Player, query = "", role?: string) {
	const res = await send("GET", `/messages${query}`, who, { role });
	expect(res.status).toBe(200);
	return (await res.json()) as ConversationPage<Card>;
}

const seen = async (who: Player, other: Player, seq: number) => {
	const res = await send("PUT", `/messages/${other.steamId}/read`, who, {
		body: { seq },
	});
	expect(res.status).toBe(200);
	return ((await res.json()) as { unread: number }).unread;
};

async function refused(res: Response, status: number, code: string) {
	expect(res.status).toBe(status);
	const body = (await res.json()) as { error: { code: string } };
	expect(body.error.code).toBe(code);
}

const texts = (page: { items: PrivateMessage[] }) =>
	page.items.map((item) => item.text);

const setAudience = (who: Player, privateMessages: PrivateMessageAudience) =>
	ProfileModel.updateOne(
		{ userId: who.userId },
		{ $set: { "settings.privateMessages": privateMessages } }
	);

const block = async (who: Player, other: Player, blocked = true) => {
	const res = await send("PUT", `/blocks/${other.steamId}`, who, {
		body: { blocked },
	});
	expect(res.status).toBe(200);
};

const befriend = (a: Player, b: Player) =>
	FollowModel.create([
		{ followeeId: b.userId, followerId: a.userId },
		{ followeeId: a.userId, followerId: b.userId },
	]);

const bells = (from: Player, to: Player, filter: { read?: boolean } = {}) =>
	NotificationModel.countDocuments({
		...filter,
		recipientId: to.userId,
		senderId: from.userId,
		type: "social.message",
	});

const pair = () => Promise.all([player(), player()]);

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
	await Promise.all([
		ConversationModel.init(),
		FollowModel.init(),
		NotificationModel.init(),
		PrivateMessageModel.init(),
		RateLimitModel.init(),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("who can read a conversation", () => {
	test("the two players, each from their own side", async () => {
		const [ana, ben] = await pair();
		await written(ana, ben, "hello ben");
		await written(ben, ana, "hello ana");
		const hers = await read(ana, ben);
		expect(texts(hers)).toEqual(["hello ana", "hello ben"]);
		expect(hers.items.map((item) => item.mine)).toEqual([false, true]);
		expect(hers.player.steamId).toBe(ben.steamId);
		const his = await read(ben, ana);
		expect(his.items.map((item) => item.mine)).toEqual([true, false]);
		expect((await inbox(ben)).items.map((row) => row.player.steamId)).toEqual([
			ana.steamId,
		]);
	});

	test("nobody else: not a third player and not staff of any role", async () => {
		const [ana, ben] = await pair();
		const eve = await player();
		const sent = await written(ana, ben, "for ben only");
		for (const role of ["user", "mod", "admin", "root"]) {
			for (const other of [ana, ben]) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential by design
				const view = await read(eve, other, "", role);
				expect(view.items).toEqual([]);
				expect(JSON.stringify(view)).not.toContain("for ben only");
			}
			expect((await inbox(eve, "", role)).items).toEqual([]);
			// There is no address with an id of a message or a conversation.
			const res = await send("GET", `/messages/${sent.id}`, eve, { role });
			expect(res.status).toBe(400);
		}
		// Marking it read from outside changes nothing for the two.
		expect(await seen(eve, ana, 1)).toBe(0);
		expect((await read(ben, ana)).unread).toBe(1);
	});

	test("signed out, nothing answers", async () => {
		const ana = await player();
		const path = `/messages/${ana.steamId}`;
		expect((await send("GET", "/messages", null)).status).toBe(401);
		expect((await send("GET", path, null)).status).toBe(401);
		expect(
			(await send("POST", path, null, { body: { text: "x" } })).status
		).toBe(401);
		expect(
			(await send("PUT", `${path}/read`, null, { body: { seq: 1 } })).status
		).toBe(401);
	});

	test("an unknown player and yourself are refused", async () => {
		const ana = await player();
		await refused(await write(ana, ana, "me"), 400, "CANNOT_MESSAGE_SELF");
		const res = await send("GET", "/messages/76561190000000009", ana);
		expect(res.status).toBe(404);
	});
});

describe("who can write", () => {
	test("a block and an unblock reach the open conversation of both, and no other", async () => {
		const [ana, ben] = await pair();
		const cleo = await player();
		await written(ana, ben, "hello ben");
		await written(ana, cleo, "hello cleo");
		// The live topic `messages` tells the owner of each row that changed.
		const told = async () => {
			const rows = await ConversationModel.collection
				.find({ blocksAt: { $exists: true } })
				.toArray();
			const ours = new Set([ana.id, ben.id, cleo.id]);
			return rows
				.filter((row) => ours.has(String(row.userId)))
				.map((row) => ({
					at: (row.blocksAt as Date).getTime(),
					sides: [String(row.userId), String(row.partnerId)],
				}));
		};
		expect(await told()).toEqual([]);

		await block(ben, ana);
		const blocked = await told();
		expect(blocked.map(({ sides }) => sides).sort()).toEqual(
			[
				[ana.id, ben.id],
				[ben.id, ana.id],
			].sort()
		);

		await new Promise((resolve) => setTimeout(resolve, 5));
		await block(ben, ana, false);
		const unblocked = await told();
		expect(unblocked).toHaveLength(2);
		const last = Math.max(...blocked.map(({ at }) => at));
		for (const { at } of unblocked) {
			expect(at).toBeGreaterThan(last);
		}
	});

	test("a block stops both, and the conversation stays readable", async () => {
		const [ana, ben] = await pair();
		await written(ana, ben, "before the block");
		await block(ben, ana);
		await refused(await write(ana, ben, "again"), 403, "BLOCKED");
		await refused(await write(ben, ana, "again"), 403, "BLOCKED");
		expect((await read(ana, ben)).stop).toBe("blocked");
		const his = await read(ben, ana);
		expect(his.stop).toBe("blocking");
		expect(texts(his)).toEqual(["before the block"]);
		// Nothing of a blocked player asks for attention.
		expect((await inbox(ben)).items[0]?.unread).toBe(0);
		expect((await newMessages(ben, new Date(0))).items).toEqual([]);
		await block(ben, ana, false);
		await written(ana, ben, "after it");
	});

	test("everyone, friends or nobody, by the recipient's setting", async () => {
		const [ana, ben] = await pair();
		await written(ana, ben, "open to everyone at first");
		await setAudience(ben, "friends");
		await refused(await write(ana, ben, "no"), 403, "MESSAGES_FRIENDS_ONLY");
		expect((await read(ana, ben)).stop).toBe("friends_only");
		// The other way is ana's setting; the page says ana cannot answer.
		expect(await read(ben, ana)).toMatchObject({
			replyStop: "friends_only",
			stop: null,
		});
		await written(ben, ana, "I can write");
		// A follow one way is not a friendship.
		await FollowModel.create({
			followeeId: ben.userId,
			followerId: ana.userId,
		});
		await refused(await write(ana, ben, "no"), 403, "MESSAGES_FRIENDS_ONLY");
		await FollowModel.deleteMany({ followerId: ana.userId });
		await befriend(ana, ben);
		await written(ana, ben, "friends now");
		await setAudience(ben, "nobody");
		await refused(await write(ana, ben, "no"), 403, "MESSAGES_OFF");
		expect((await read(ana, ben)).stop).toBe("nobody");
	});

	test("a banned player reads but does not write", async () => {
		const [ana, ben] = await pair();
		await written(ben, ana, "hi");
		const res = await send("POST", `/messages/${ben.steamId}`, ana, {
			banned: true,
			body: { text: "hi" },
		});
		expect(res.status).toBe(403);
		expect(texts(await read(ana, ben))).toEqual(["hi"]);
	});

	test("empty and too long messages are refused", async () => {
		const [ana, ben] = await pair();
		expect((await write(ana, ben, "   \n ")).status).toBe(400);
		expect((await write(ana, ben, "x".repeat(1001))).status).toBe(400);
		expect((await written(ana, ben, " x ")).text).toBe("x");
	});
});

describe("sending", () => {
	test("needs an Idempotency-Key, and one key is one message", async () => {
		const [ana, ben] = await pair();
		const bare = await send("POST", `/messages/${ben.steamId}`, ana, {
			body: { text: "x" },
			key: null,
		});
		expect(bare.status).toBe(400);
		const key = crypto.randomUUID();
		const first = await (await write(ana, ben, "once", key)).json();
		const again = await (await write(ana, ben, "once", key)).json();
		expect(again).toEqual(first);
		expect(texts(await read(ben, ana))).toEqual(["once"]);
		expect((await read(ben, ana)).unread).toBe(1);
	});

	test("messages at the same moment keep an order without gaps", async () => {
		const [ana, ben] = await pair();
		await Promise.all([
			sendPrivateMessage(ana.userId, ben.userId, "a"),
			sendPrivateMessage(ben.userId, ana.userId, "b"),
			sendPrivateMessage(ana.userId, ben.userId, "c"),
		]);
		const { items } = await read(ana, ben);
		expect(items.map((item) => item.seq)).toEqual([3, 2, 1]);
	});

	test("only so many new players an hour; answers never count", async () => {
		const ana = await player();
		const others = await Promise.all(
			Array.from({ length: NEW_CONVERSATIONS_PER_HOUR + 1 }, () => player())
		);
		const last = others.pop() as Player;
		for (const other of others) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts them in order
			await written(ana, other, "hi");
		}
		const over = await write(ana, last, "hi");
		// It says when the hour ends, not "in 10 seconds".
		expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(3000);
		await refused(over, 429, "RATE_LIMITED");
		await written(ana, others[0] as Player, "still fine");
		await written(last, ana, "I write first");
		await written(ana, last, "so I can answer");
	});
});

describe("reading", () => {
	test("a conversation loads a page at a time, newest first", async () => {
		const [ana, ben] = await pair();
		for (const text of ["1", "2", "3", "4", "5"]) {
			// biome-ignore lint/performance/noAwaitInLoops: the order is under test
			await sendPrivateMessage(ana.userId, ben.userId, text);
		}
		const first = await read(ben, ana, "?limit=2");
		expect(texts(first)).toEqual(["5", "4"]);
		const second = await read(ben, ana, `?limit=2&before=${first.nextBefore}`);
		expect(texts(second)).toEqual(["3", "2"]);
		const third = await read(ben, ana, `?limit=2&before=${second.nextBefore}`);
		expect(texts(third)).toEqual(["1"]);
		expect(third.nextBefore).toBeNull();
	});

	test("the inbox loads a page at a time, latest first", async () => {
		const me = await player();
		const others = await Promise.all([player(), player(), player()]);
		for (const other of others) {
			// biome-ignore lint/performance/noAwaitInLoops: the order is under test
			await sendPrivateMessage(other.userId, me.userId, other.steamId);
		}
		const first = await inbox(me, "?limit=2");
		expect(first.items.map((row) => row.last.text)).toEqual([
			others[2]?.steamId ?? "",
			others[1]?.steamId ?? "",
		]);
		const rest = await inbox(
			me,
			`?limit=2&cursor=${encodeURIComponent(first.nextCursor ?? "")}`
		);
		expect(rest.items.map((row) => row.last.text)).toEqual([
			others[0]?.steamId ?? "",
		]);
		expect(rest.nextCursor).toBeNull();
	});

	test("unread goes down as far as was seen, and never back up", async () => {
		const [ana, ben] = await pair();
		for (const text of ["1", "2", "3"]) {
			// biome-ignore lint/performance/noAwaitInLoops: the order is under test
			await sendPrivateMessage(ana.userId, ben.userId, text);
		}
		expect((await inbox(ben)).items[0]?.unread).toBe(3);
		expect((await inbox(ana)).items[0]?.unread).toBe(0);
		expect((await newMessages(ben, new Date(0))).items).toHaveLength(1);
		expect(await seen(ben, ana, 2)).toBe(1);
		expect(await seen(ben, ana, 1)).toBe(1);
		// A number from the future is the newest message, not more.
		expect(await seen(ben, ana, 99)).toBe(0);
		await sendPrivateMessage(ana.userId, ben.userId, "4");
		expect((await read(ben, ana)).unread).toBe(1);
		expect((await newMessages(ana, new Date(0))).items).toEqual([]);
	});

	test("one bell per conversation, without the text, cleared by reading", async () => {
		const [ana, ben] = await pair();
		await written(ana, ben, "a secret");
		await written(ana, ben, "another");
		expect(await bells(ana, ben)).toBe(1);
		const bell = await NotificationModel.findOne({
			recipientId: ben.userId,
			type: "social.message",
		}).lean();
		expect(JSON.stringify(bell)).not.toContain("secret");
		expect(bell?.payload).toMatchObject({ href: `/messages/${ana.steamId}` });
		await seen(ben, ana, 2);
		expect(await bells(ana, ben, { read: false })).toBe(0);
		// The conversation is open on ben's screen: no bell for the next one.
		await written(ana, ben, "while you read");
		expect(await bells(ana, ben, { read: false })).toBe(0);
		await seen(ben, ana, 3);
		await runLateBells();
		expect(await bells(ana, ben, { read: false })).toBe(0);
		// Ben just left it: the bell comes when the message stays unread.
		await written(ana, ben, "are you still there?");
		expect(await bells(ana, ben, { read: false })).toBe(0);
		await runLateBells();
		expect(await bells(ana, ben, { read: false })).toBe(1);
		await seen(ben, ana, 4);
		await ConversationModel.updateOne(
			{ partnerId: ana.userId, userId: ben.userId },
			{ $set: { readAt: new Date(Date.now() - 10 * 60_000) } }
		);
		await written(ana, ben, "much later");
		expect(await bells(ana, ben, { read: false })).toBe(1);
		expect(await bells(ana, ben)).toBe(1);
	});
});
