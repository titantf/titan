// HTTP-level checks of the chat routes: Idempotency-Key replay / reuse /
// concurrency on every create path (messages, emotes, LFG parties,
// favourites), the standard error shape and the pagination shapes.
// Needs the server env (like app.test.ts).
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

const {
	ActivityModel,
	ChatMessageModel,
	EmoteFavouriteModel,
	EmoteModel,
	LfgPartyModel,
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
			LfgPartyModel,
			MarriageModel,
			ActivityModel,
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

idempotentCreatePath("lfg party", {
	body: (n) => ({ tags: ["Payload"], title: `Party ${n}` }),
	count: (user) =>
		LfgPartyModel.countDocuments({
			leaderId: new mongoose.Types.ObjectId(user.id),
		}),
	otherBody: { title: "Another party" },
	path: "/lfg",
});

describe("chat create paths", () => {
	test("a party and its activity are written once on replay", async () => {
		const user = await makeUser();
		const key = randomUUID();
		const body = { title: "Replay party" };
		const first = await call("POST", "/api/chat/lfg", { body, key, user });
		const { id } = (await first.json()) as { id: string };
		await call("POST", "/api/chat/lfg", { body, key, user });
		expect(await ActivityModel.countDocuments({ refId: id })).toBe(1);
	});

	test("unknown LFG tags are a validation error", async () => {
		const user = await makeUser();
		const res = await call("POST", "/api/chat/lfg", {
			body: { tags: ["Not A Tag"], title: "x" },
			key: randomUUID(),
			user,
		});
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("VALIDATION_ERROR");
	});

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

	test("a favourite retried with the same key replays instead of 409", async () => {
		const [owner, fan] = [await makeUser(), await makeUser()];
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

	test("posting requires sign-in", async () => {
		const res = await call("POST", "/api/chat/messages", {
			body: { channel: "global", message: "hi" },
			key: randomUUID(),
		});
		expect(res.status).toBe(401);
	});
});

describe("chat list shapes", () => {
	test("GET /lfg is a cursor page", async () => {
		const res = await call("GET", "/api/chat/lfg?limit=1");
		expect(res.status).toBe(200);
		const page = (await res.json()) as {
			items: unknown[];
			nextCursor: string | null;
		};
		expect(page.items).toHaveLength(1);
		expect(typeof page.nextCursor).toBe("string");
		const next = await call(
			"GET",
			`/api/chat/lfg?limit=1&cursor=${page.nextCursor}`
		);
		expect(next.status).toBe(200);
	});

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
		};
		expect(typeof body.emotes).toBe("object");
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

	test("the list needs sign-in", async () => {
		const res = await call("GET", "/api/chat/channels");
		expect(res.status).toBe(401);
	});
});
