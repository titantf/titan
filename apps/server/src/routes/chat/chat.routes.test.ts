// HTTP-level checks of the chat routes: Idempotency-Key replay / reuse /
// concurrency on every create path (messages, emotes, favourites), the standard
// error and pagination shapes. Needs the server env.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const db = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { chatHub } = await import("../../services/chat/live/hub");
const { setBlock } = await import("../../services/social/blocks");

const {
	ChatMessageModel,
	EmoteFavouriteModel,
	EmoteModel,
	MarriageModel,
	mongoose,
	ProfileModel,
} = db;
const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

let seq = 0;
async function makeUser(role = "user"): Promise<TestUser> {
	seq += 1;
	const ctx = await auth.$context;
	const steamId = `765611980000${String(20_000 + seq)}`;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `${role}-${seq}`,
			role,
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.collection.insertOne({
		activityStreak: 0,
		gems: 0,
		name: `${role}-${seq}`,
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

const errorCode = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[
			db.UserModel,
			db.IdempotencyRecordModel,
			db.ChatQuotaLockModel,
			ChatMessageModel,
			EmoteModel,
			EmoteFavouriteModel,
			MarriageModel,
		].map((m) => m.createCollection().then(() => m.syncIndexes()))
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

/**
 * The shared idempotency contract of one create path: key required, exact
 * replay returns the stored response without a second write, a different
 * payload under the same key is rejected, and N concurrent requests with one
 * key write exactly once.
 */
function idempotentCreatePath(
	name: string,
	{
		body,
		otherBody,
		count,
		path,
	}: {
		body: (n: number) => unknown;
		otherBody: unknown;
		count: (user: TestUser) => Promise<number>;
		path: string;
	}
) {
	describe(`POST /api/chat${path} idempotency (${name})`, () => {
		test("requires an Idempotency-Key", async () => {
			const user = await makeUser();
			const res = await call("POST", `/api/chat${path}`, {
				body: body(0),
				user,
			});
			expect(res.status).toBe(400);
			expect(await count(user)).toBe(0);
		});

		test("an exact replay returns the stored response, one write", async () => {
			const user = await makeUser();
			const key = randomUUID();
			const first = await call("POST", `/api/chat${path}`, {
				body: body(1),
				key,
				user,
			});
			expect(first.status).toBe(201);
			const firstBody = await first.json();
			const replay = await call("POST", `/api/chat${path}`, {
				body: body(1),
				key,
				user,
			});
			expect(replay.status).toBe(201);
			expect(replay.headers.get("idempotent-replayed")).toBe("true");
			expect(await replay.json()).toEqual(firstBody);
			expect(await count(user)).toBe(1);
		});

		test("the same key with another payload is rejected", async () => {
			const user = await makeUser();
			const key = randomUUID();
			const first = await call("POST", `/api/chat${path}`, {
				body: body(2),
				key,
				user,
			});
			expect(first.status).toBe(201);
			const reused = await call("POST", `/api/chat${path}`, {
				body: otherBody,
				key,
				user,
			});
			expect(reused.status).toBe(409);
			expect(await errorCode(reused)).toBe("IDEMPOTENCY_KEY_REUSED");
			expect(await count(user)).toBe(1);
		});

		test("concurrent requests with one key write exactly once", async () => {
			const user = await makeUser();
			const key = randomUUID();
			const responses = await Promise.all(
				Array.from({ length: 4 }, () =>
					call("POST", `/api/chat${path}`, { body: body(3), key, user })
				)
			);
			const statuses = responses.map((r) => r.status);
			expect(statuses.filter((s) => s === 201).length).toBeGreaterThanOrEqual(
				1
			);
			const others = responses.filter((r) => r.status !== 201);
			expect(others.every((r) => r.status === 409)).toBe(true);
			const codes = await Promise.all(others.map(errorCode));
			expect(codes.every((code) => code === "IN_PROGRESS")).toBe(true);
			expect(await count(user)).toBe(1);
		});
	});
}

idempotentCreatePath("chat message", {
	body: (n) => ({ channel: "global", message: `hello ${n}` }),
	count: (user) => ChatMessageModel.countDocuments({ steamId: user.steamId }),
	otherBody: { channel: "global", message: "something else" },
	path: "/messages",
});

idempotentCreatePath("emote", {
	body: (n) => ({
		image: `https://cdn.example.com/e${n}.png`,
		name: `emote${seq}x${n}`,
	}),
	count: (user) =>
		EmoteModel.countDocuments({
			creatorId: new mongoose.Types.ObjectId(user.id),
		}),
	otherBody: { image: "https://cdn.example.com/other.png", name: "otheremote" },
	path: "/emotes",
});

describe("chat create paths", () => {
	test("duplicate emote names keep their domain code", async () => {
		const [a, b] = [await makeUser(), await makeUser()];
		const body = { image: "https://cdn.example.com/dup.png", name: "dupname" };
		const first = await call("POST", "/api/chat/emotes", {
			body,
			key: randomUUID(),
			user: a,
		});
		expect(first.status).toBe(201);
		const second = await call("POST", "/api/chat/emotes", {
			body,
			key: randomUUID(),
			user: b,
		});
		expect(second.status).toBe(409);
		expect(await errorCode(second)).toBe("EMOTE_EXISTS");
	});

	test("emote quota holds under concurrent creates with distinct keys", async () => {
		const user = await makeUser();
		const responses = await Promise.all(
			Array.from({ length: 8 }, (_, n) =>
				call("POST", "/api/chat/emotes", {
					body: {
						image: `https://cdn.example.com/q${n}.png`,
						name: `quota${seq}n${n}`,
					},
					key: randomUUID(),
					user,
				})
			)
		);
		const created = responses.filter((r) => r.status === 201).length;
		expect(created).toBe(5);
		expect(
			await EmoteModel.countDocuments({
				creatorId: new mongoose.Types.ObjectId(user.id),
			})
		).toBe(5);
	});

	test("only staff approve or reject, and a rejection needs a reason", async () => {
		const [owner, mod] = [await makeUser(), await makeUser("mod")];
		const image = "https://cdn.example.com/wait.png";
		const add = async (name: string) => {
			const res = await call("POST", "/api/chat/emotes", {
				body: { image, name },
				key: randomUUID(),
				user: owner,
			});
			expect(res.status).toBe(201);
			const created = (await res.json()) as { id: string; waiting: boolean };
			expect(created.waiting).toBe(true);
			return `/api/chat/emotes/${created.id}`;
		};
		const [yes, no] = [await add(`yes${seq}`), await add(`no${seq}`)];
		const list = async (user?: TestUser) => {
			const res = await call("GET", "/api/chat/emotes", { user });
			const { waiting } = (await res.json()) as { waiting: { name: string }[] };
			return waiting.length;
		};
		expect(await list()).toBe(0);
		expect(await list(owner)).toBe(2);
		expect((await call("POST", `${yes}/approve`, { user: owner })).status).toBe(
			403
		);
		const decide = (path: string, body?: unknown) =>
			call("POST", path, { body, key: randomUUID(), user: mod });
		expect((await decide(`${yes}/approve`)).status).toBe(200);
		expect((await decide(`${no}/reject`, {})).status).toBe(400);
		const reason = { reason: "Not a clear picture" };
		expect((await decide(`${no}/reject`, reason)).status).toBe(200);
		const again = await decide(`${no}/reject`, reason);
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("EMOTE_DECIDED");
		expect(await list(owner)).toBe(0);
	});

	test("a favourite retried with the same key replays instead of 409", async () => {
		// A staff emote needs no approval.
		const [owner, fan] = [await makeUser("mod"), await makeUser()];
		const created = await call("POST", "/api/chat/emotes", {
			body: { image: "https://cdn.example.com/fav.png", name: `fav${seq}` },
			key: randomUUID(),
			user: owner,
		});
		const { id } = (await created.json()) as { id: string };
		const key = randomUUID();
		const first = await call("POST", `/api/chat/emotes/${id}/favourite`, {
			key,
			user: fan,
		});
		expect(first.status).toBe(201);
		const replay = await call("POST", `/api/chat/emotes/${id}/favourite`, {
			key,
			user: fan,
		});
		expect(replay.status).toBe(201);
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		const fresh = await call("POST", `/api/chat/emotes/${id}/favourite`, {
			key: randomUUID(),
			user: fan,
		});
		expect(fresh.status).toBe(409);
		expect(await errorCode(fresh)).toBe("ALREADY_FAVOURITED");
		expect(
			await EmoteFavouriteModel.countDocuments({
				emoteId: new mongoose.Types.ObjectId(id),
			})
		).toBe(1);
	});

	test("a ban blocks posting until it ends, without a new sign-in (#3647)", async () => {
		const user = await makeUser("mod");
		const post = () =>
			call("POST", "/api/chat/messages", {
				body: { channel: "global", message: "hello again" },
				key: randomUUID(),
				user,
			});
		const banUntil = (banExpires: Date) =>
			db.UserModel.updateOne(
				{ _id: user.id },
				{ $set: { banExpires, banned: true } }
			);
		await banUntil(new Date(Date.now() + 60_000));
		expect((await post()).status).toBe(403);
		await banUntil(new Date(Date.now() - 1000));
		expect((await post()).status).toBe(201);
	});

	test("a long message is never cut in half an emoji", async () => {
		const user = await makeUser();
		const start = "x".repeat(499);
		const res = await call("POST", "/api/chat/messages", {
			body: { channel: "global", message: `${start}😀` },
			key: randomUUID(),
			user,
		});
		expect(res.status).toBe(201);
		const stored = await ChatMessageModel.findOne({
			steamId: user.steamId,
		}).lean();
		expect(stored?.message).toBe(start);
	});

	test("posting requires sign-in", async () => {
		const res = await call("POST", "/api/chat/messages", {
			body: { channel: "global", message: "hi" },
			key: randomUUID(),
		});
		expect(res.status).toBe(401);
	});
});

describe("chat list shapes", () => {
	test("GET /couples is a page result", async () => {
		const res = await call("GET", "/api/chat/couples?page=1&limit=10");
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({
			items: [],
			limit: 10,
			page: 1,
			pages: 1,
			total: 0,
		});
		const tooBig = await call("GET", "/api/chat/couples?limit=101");
		expect(tooBig.status).toBe(400);
	});
});

describe("chat channel previews", () => {
	interface Row {
		id: string;
		last: { author: string; message: string; mine: boolean } | null;
	}
	const globalRow = async (user: TestUser) => {
		const res = await call("GET", "/api/chat/channels", { user });
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			channels: Row[];
			emotes: Record<string, string>;
			live: string;
		};
		expect(typeof body.emotes).toBe("object");
		// The place the list's live stream goes on from.
		expect(chatHub().parse(body.live)).not.toBeNull();
		return body.channels.find((c) => c.id === "global");
	};

	test("Global shows the newest message, as You for its author", async () => {
		const author = await makeUser();
		const authorName = `user-${seq}`;
		const reader = await makeUser();
		const long = `newest ${"x".repeat(200)}\n\nend`;
		const posted = await call("POST", "/api/chat/messages", {
			body: { channel: "global", message: long },
			key: randomUUID(),
			user: author,
		});
		expect(posted.status).toBe(201);

		const forReader = await globalRow(reader);
		expect(forReader?.last?.mine).toBe(false);
		expect(forReader?.last?.author).toBe(authorName);
		expect(forReader?.last?.message.startsWith("newest xxx")).toBe(true);
		// One line, cut to the preview length with an ellipsis.
		expect(forReader?.last?.message).not.toContain("\n");
		expect([...(forReader?.last?.message ?? "")].length).toBe(120);
		expect(forReader?.last?.message.endsWith("…")).toBe(true);

		const forAuthor = await globalRow(author);
		expect(forAuthor?.last?.mine).toBe(true);
	});

	const say = async (user: TestUser, message: string) => {
		const res = await call("POST", "/api/chat/messages", {
			body: { channel: "global", message },
			key: randomUUID(),
			user,
		});
		expect(res.status).toBe(201);
	};

	test("a blocked player's message is passed over, for the blocker only", async () => {
		const reader = await makeUser();
		const friend = await makeUser();
		const pest = await makeUser();
		await say(friend, "from a friend");
		await say(pest, "from a pest");
		expect((await globalRow(reader))?.last?.message).toBe("from a pest");

		await setBlock(new mongoose.Types.ObjectId(reader.id), pest.steamId, true);
		expect((await globalRow(reader))?.last?.message).toBe("from a friend");
		expect((await globalRow(friend))?.last?.message).toBe("from a pest");
	});

	test("a deleted message gives way to the one before it", async () => {
		const author = await makeUser();
		await say(author, "stays");
		await say(author, "goes");
		await ChatMessageModel.deleteOne({ message: "goes" });
		expect((await globalRow(author))?.last?.message).toBe("stays");
	});

	test("the list needs sign-in", async () => {
		const res = await call("GET", "/api/chat/channels");
		expect(res.status).toBe(401);
	});
});
