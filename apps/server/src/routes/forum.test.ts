// HTTP tests for /api/forum mutation paths that pay a daily reward or cast a
// vote: they require an Idempotency-Key, an exact replay returns the stored
// response without repeating the effect, and concurrent duplicates (same key)
// or parallel distinct requests apply/pay once. Also covers the cursor feed
// and the standard error shape.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import { clearTestDatabase, SERVER_TEST_DB_URL } from "../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	EmoteModel,
	ForumCommentModel,
	ForumReactionModel,
	ForumThreadModel,
	LedgerEntryModel,
	mongoose,
	PollVoteModel,
	ProfileModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

let n = 0;
async function makeUser(role = "user"): Promise<TestUser> {
	n += 1;
	const steamId = `765611980000${String(20_000 + n)}`;
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `${role}-${n}`,
			role,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({ name: `${role}-${n}`, steamId, userId: user.id });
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
	user: TestUser | null,
	{ body, key }: { body?: unknown; key?: string | null } = {}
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
	return app.request(`/api/forum${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

const gemsOf = async (u: TestUser) =>
	(await ProfileModel.findOne({ userId: u.id }).lean())?.gems ?? -1;

/** A thread by a fresh author (thread creation is rate limited per user). */
async function makeThread(
	extra: Record<string, unknown> = {}
): Promise<string> {
	const res = await call("POST", "/threads", await makeUser(), {
		body: { message: "hello", tagIds: [], title: "thread", ...extra },
		key: randomUUID(),
	});
	expect(res.status).toBe(201);
	return ((await res.json()) as { id: string }).id;
}

interface SpendCase {
	body?: unknown;
	/** Assert the effect happened (and the reward was paid) exactly once. */
	check: () => Promise<void>;
	method: string;
	path: string;
	status: number;
	user: TestUser;
}

let author: TestUser;
let emoteId: string;

beforeAll(async () => {
	author = await makeUser();
	const emote = await EmoteModel.create({
		creatorId: author.id,
		image: "https://example.com/e.png",
		name: "pog",
		steamId: author.steamId,
	});
	emoteId = String(emote._id);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** Every reward-paying / vote forum mutation, freshly set up per call. */
const SPEND_PATHS: Record<string, () => Promise<SpendCase>> = {
	"create comment": async () => {
		const threadId = await makeThread();
		const user = await makeUser();
		return {
			body: { content: "first!" },
			check: async () => {
				expect(
					await ForumCommentModel.countDocuments({
						authorId: user.id,
						threadId,
					})
				).toBe(1);
				expect(await gemsOf(user)).toBe(3);
			},
			method: "POST",
			path: `/threads/${threadId}/comments`,
			status: 201,
			user,
		};
	},
	"create thread": async () => {
		const user = await makeUser();
		return {
			body: { message: "body", tagIds: [], title: "once" },
			check: async () => {
				expect(
					await ForumThreadModel.countDocuments({ authorId: user.id })
				).toBe(1);
				expect(await gemsOf(user)).toBe(20);
				expect(
					await LedgerEntryModel.countDocuments({
						reason: "progression.daily.forumThread",
						userId: user.id,
					})
				).toBe(1);
			},
			method: "POST",
			path: "/threads",
			status: 201,
			user,
		};
	},
	"poll vote": async () => {
		const threadId = await makeThread({
			poll: { length: 0, options: ["a", "b"], question: "q?" },
		});
		const user = await makeUser();
		const detail = (await (
			await call("GET", `/threads/${threadId}`, user)
		).json()) as { poll: { id: string; options: { id: string }[] } };
		return {
			body: { optionId: detail.poll.options[1]?.id },
			check: async () => {
				expect(
					await PollVoteModel.countDocuments({
						pollId: detail.poll.id,
						userId: user.id,
					})
				).toBe(1);
				const thread = await ForumThreadModel.findById(threadId).lean();
				expect(thread?.score).toBe(1);
			},
			method: "POST",
			path: `/threads/${threadId}/poll/vote`,
			status: 200,
			user,
		};
	},
	react: async () => {
		const threadId = await makeThread();
		const user = await makeUser();
		return {
			body: { emoteId },
			check: async () => {
				// A repeated toggle would have removed the reaction again.
				expect(
					await ForumReactionModel.countDocuments({ threadId, userId: user.id })
				).toBe(1);
				const thread = await ForumThreadModel.findById(threadId).lean();
				expect(thread?.reactionCount).toBe(1);
				expect(await gemsOf(user)).toBe(2);
			},
			method: "POST",
			path: `/threads/${threadId}/reactions`,
			status: 200,
			user,
		};
	},
};

describe("forum reward/vote paths over HTTP", () => {
	for (const [name, setup] of Object.entries(SPEND_PATHS)) {
		describe(name, () => {
			// Fixtures (user, thread, poll) are built in a hook, not in the timed
			// test body: under load their setup must not eat the test's budget.
			let c: SpendCase;
			beforeEach(async () => {
				c = await setup();
			});

			test("requires an Idempotency-Key", async () => {
				const res = await call(c.method, c.path, c.user, {
					body: c.body,
					key: null,
				});
				expect(res.status).toBe(400);
				const body = (await res.json()) as { error: { code: string } };
				expect(body.error.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
			});

			test("an exact replay returns the stored response once", async () => {
				const key = randomUUID();
				const first = await call(c.method, c.path, c.user, {
					body: c.body,
					key,
				});
				expect(first.status).toBe(c.status);
				const firstBody = await first.json();
				const second = await call(c.method, c.path, c.user, {
					body: c.body,
					key,
				});
				expect(second.status).toBe(c.status);
				expect(second.headers.get("idempotent-replayed")).toBe("true");
				expect(await second.json()).toEqual(firstBody);
				await c.check();
			});

			test("concurrent duplicates apply the effect once", async () => {
				const key = randomUUID();
				// ≤ 4: the thread-create rate limit (5 / 10 min) counts every attempt.
				const responses = await Promise.all(
					Array.from({ length: 4 }, () =>
						call(c.method, c.path, c.user, { body: c.body, key })
					)
				);
				const fresh = responses.filter(
					(r) => r.status === c.status && !r.headers.get("idempotent-replayed")
				);
				expect(fresh).toHaveLength(1);
				for (const r of responses) {
					expect([c.status, 409]).toContain(r.status);
				}
				await c.check();
			});
		});
	}

	test("parallel distinct comments pay the daily reward once", async () => {
		const threadId = await makeThread();
		const user = await makeUser();
		const responses = await Promise.all(
			Array.from({ length: 4 }, (_, i) =>
				call("POST", `/threads/${threadId}/comments`, user, {
					body: { content: `comment ${i}` },
					key: randomUUID(),
				})
			)
		);
		for (const r of responses) {
			expect(r.status).toBe(201);
		}
		expect(await gemsOf(user)).toBe(3);
	});

	test("parallel votes with distinct keys count once", async () => {
		const threadId = await makeThread({
			poll: { length: 0, options: ["a", "b"], question: "q?" },
		});
		const user = await makeUser();
		const detail = (await (
			await call("GET", `/threads/${threadId}`, user)
		).json()) as { poll: { options: { id: string }[] } };
		const responses = await Promise.all(
			Array.from({ length: 4 }, () =>
				call("POST", `/threads/${threadId}/poll/vote`, user, {
					body: { optionId: detail.poll.options[0]?.id },
					key: randomUUID(),
				})
			)
		);
		const codes = responses.map((r) => r.status).sort();
		expect(codes).toEqual([200, 409, 409, 409]);
		const conflict = responses.find((r) => r.status === 409);
		const body = (await conflict?.json()) as { error: { code: string } };
		expect(body.error.code).toBe("ALREADY_VOTED");
	});
});

describe("forum toggles and feeds over HTTP", () => {
	test("a replayed like toggle does not unlike", async () => {
		const threadId = await makeThread();
		const commenter = await makeUser();
		const created = (await (
			await call("POST", `/threads/${threadId}/comments`, commenter, {
				body: { content: "like me" },
				key: randomUUID(),
			})
		).json()) as { comment: { id: string } };
		const liker = await makeUser();
		const key = randomUUID();
		const path = `/comments/${created.comment.id}/like`;
		const first = await call("POST", path, liker, { key });
		const second = await call("POST", path, liker, { key });
		expect(await first.json()).toEqual({ liked: true, likes: 1 });
		expect(second.headers.get("idempotent-replayed")).toBe("true");
		expect(await second.json()).toEqual({ liked: true, likes: 1 });
	});

	test("PUT like/subscription/reaction set explicit state and are retry-safe", async () => {
		const threadId = await makeThread();
		const commenter = await makeUser();
		const created = (await (
			await call("POST", `/threads/${threadId}/comments`, commenter, {
				body: { content: "set me" },
				key: randomUUID(),
			})
		).json()) as { comment: { id: string } };
		const user = await makeUser();
		const likePath = `/comments/${created.comment.id}/like`;
		const first = await call("PUT", likePath, user, { body: { liked: true } });
		expect(await first.json()).toEqual({ liked: true, likes: 1 });
		const second = await call("PUT", likePath, user, { body: { liked: true } });
		expect(await second.json()).toEqual({ liked: true, likes: 1 });
		const unliked = await call("PUT", likePath, user, {
			body: { liked: false },
		});
		expect(await unliked.json()).toEqual({ liked: false, likes: 0 });
		const stillUnliked = await call("PUT", likePath, user, {
			body: { liked: false },
		});
		expect(await stillUnliked.json()).toEqual({ liked: false, likes: 0 });

		const subPath = `/threads/${threadId}/subscription`;
		const sub1 = await call("PUT", subPath, user, {
			body: { subscribed: true },
		});
		expect(await sub1.json()).toEqual({ subscribed: true });
		const sub2 = await call("PUT", subPath, user, {
			body: { subscribed: true },
		});
		expect(await sub2.json()).toEqual({ subscribed: true });
		const off = await call("PUT", subPath, user, {
			body: { subscribed: false },
		});
		expect(await off.json()).toEqual({ subscribed: false });

		const reactPath = `/threads/${threadId}/reactions`;
		const react1 = await call("PUT", reactPath, user, {
			body: { emoteId, reacted: true },
		});
		expect(react1.status).toBe(200);
		const react2 = await call("PUT", reactPath, user, {
			body: { emoteId, reacted: true },
		});
		expect(react2.status).toBe(200);
		expect(
			await ForumReactionModel.countDocuments({ threadId, userId: user.id })
		).toBe(1);
		expect(
			(await ForumThreadModel.findById(threadId).lean())?.reactionCount
		).toBe(1);
		expect(await gemsOf(user)).toBe(2);
		await call("PUT", reactPath, user, { body: { emoteId, reacted: false } });
		await call("PUT", reactPath, user, { body: { emoteId, reacted: false } });
		expect(
			await ForumReactionModel.countDocuments({ threadId, userId: user.id })
		).toBe(0);
		expect(
			(await ForumThreadModel.findById(threadId).lean())?.reactionCount
		).toBe(0);
	});

	test("GET /threads pages with a cursor", async () => {
		const user = await makeUser();
		await Promise.all(
			Array.from({ length: 3 }, (_, i) =>
				call("POST", "/threads", user, {
					body: { message: "m", tagIds: [], title: `cursor ${i}` },
					key: randomUUID(),
				})
			)
		);
		const first = await call("GET", "/threads?feed=new&limit=2", null);
		expect(first.status).toBe(200);
		const page = (await first.json()) as {
			items: { id: string }[];
			nextCursor: string | null;
		};
		expect(page.items).toHaveLength(2);
		expect(page.nextCursor).toBeString();
		const next = (await (
			await call(
				"GET",
				`/threads?feed=new&limit=2&cursor=${encodeURIComponent(page.nextCursor ?? "")}`,
				null
			)
		).json()) as { items: { id: string }[] };
		expect(next.items.length).toBeGreaterThan(0);
		expect(next.items.some((t) => page.items.some((p) => p.id === t.id))).toBe(
			false
		);
	});

	test("domain errors keep their code", async () => {
		const res = await call(
			"POST",
			`/threads/${new mongoose.Types.ObjectId()}/comments`,
			await makeUser(),
			{ body: { content: "x" }, key: randomUUID() }
		);
		expect(res.status).toBe(404);
		const body = (await res.json()) as { error: { code: string } };
		expect(body.error.code).toBe("THREAD_NOT_FOUND");
	});
});
