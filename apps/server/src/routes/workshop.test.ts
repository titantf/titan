// HTTP tests for the /api/workshop spend paths (vote creation spends a voting
// ticket, normal ballots pay credits, ticket ballots spend tickets): each
// requires an Idempotency-Key, an exact replay returns the stored response
// without spending/paying again, concurrent duplicates apply once, and
// parallel distinct requests are still guarded by the domain rules. Also
// covers the cursor-paginated lists and the standard error shape.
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
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
	VOTING_TICKET_LEGACY_ITEM_ID,
	VoteModel,
	VoteOptionModel,
	VoteResultModel,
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

let ticketItemId: InstanceType<typeof mongoose.Types.ObjectId>;
let n = 0;

async function makeUser({
	role = "user",
	tickets = 0,
}: {
	role?: string;
	tickets?: number;
} = {}): Promise<TestUser> {
	n += 1;
	const steamId = `765611980000${String(30_000 + n)}`;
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
	if (tickets > 0) {
		await InventoryItemModel.create({
			itemId: ticketItemId,
			quantity: tickets,
			steamId,
			userId: user.id,
		});
	}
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
	return app.request(`/api/workshop${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

const ticketsOf = async (u: TestUser) => {
	const rows = await InventoryItemModel.find({
		itemId: ticketItemId,
		userId: u.id,
	}).lean();
	return rows.reduce((sum, r) => sum + (r.quantity ?? 0), 0);
};

const creditsOf = async (u: TestUser) =>
	(await ProfileModel.findOne({ userId: u.id }).lean())?.credits ?? -1;

/** A vote seeded directly (no ticket cost) with options A, B, C. */
async function seedVote(extra: Record<string, unknown> = {}) {
	const vote = await VoteModel.create({
		allowMultiple: true,
		allowVotingTickets: true,
		title: "Seeded",
		userId: new mongoose.Types.ObjectId(),
		...extra,
	});
	const options = await VoteOptionModel.insertMany(
		["A", "B", "C"].map((text, position) => ({
			position,
			text,
			voteId: vote._id,
		}))
	);
	return { id: String(vote._id), options: options.map((o) => String(o._id)) };
}

interface SpendCase {
	body: unknown;
	/** Assert the spend/payout happened exactly once. */
	check: () => Promise<void>;
	method: string;
	path: string;
	status: number;
	user: TestUser;
}

beforeAll(async () => {
	await mongoose.connection.asPromise();
	const ticket = await StoreItemModel.create({
		legacyId: VOTING_TICKET_LEGACY_ITEM_ID,
		name: "Voting Ticket",
	});
	ticketItemId = ticket._id;
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

const SPEND_PATHS: Record<string, () => Promise<SpendCase>> = {
	"create vote (1 voting ticket)": async () => {
		const user = await makeUser({ tickets: 3 });
		return {
			body: { options: ["Yes", "No"], title: "Add more maps?" },
			check: async () => {
				expect(await VoteModel.countDocuments({ userId: user.id })).toBe(1);
				expect(await ticketsOf(user)).toBe(2);
			},
			method: "POST",
			path: "/votes",
			status: 201,
			user,
		};
	},
	"normal ballot (credit payout)": async () => {
		const vote = await seedVote({ maxReward: 250, minReward: 250 });
		const user = await makeUser();
		return {
			body: { optionIds: [vote.options[0]] },
			check: async () => {
				expect(
					await VoteResultModel.countDocuments({
						userId: user.id,
						voteId: vote.id,
					})
				).toBe(1);
				expect(await creditsOf(user)).toBe(250);
				expect(
					await LedgerEntryModel.countDocuments({
						reason: "vote.payout",
						userId: user.id,
					})
				).toBe(1);
			},
			method: "POST",
			path: `/votes/${vote.id}/ballots`,
			status: 200,
			user,
		};
	},
	"ticket ballot (1 ticket per option)": async () => {
		const vote = await seedVote();
		const user = await makeUser({ tickets: 5 });
		return {
			body: { optionIds: vote.options.slice(0, 2), ticket: true },
			check: async () => {
				expect(
					await VoteResultModel.countDocuments({
						userId: user.id,
						voteId: vote.id,
						votingTicket: true,
					})
				).toBe(2);
				expect(await ticketsOf(user)).toBe(3);
			},
			method: "POST",
			path: `/votes/${vote.id}/ballots`,
			status: 200,
			user,
		};
	},
};

describe("workshop spend paths over HTTP", () => {
	for (const [name, setup] of Object.entries(SPEND_PATHS)) {
		describe(name, () => {
			// Fixtures are built in a hook, not in the timed test body.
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

			test("an exact replay returns the stored response and spends once", async () => {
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

			test("the same key with another payload is rejected", async () => {
				const key = randomUUID();
				await call(c.method, c.path, c.user, { body: c.body, key });
				const reused = await call(c.method, c.path, c.user, {
					body: { ...(c.body as object), extra: 1 },
					key,
				});
				expect(reused.status).toBe(409);
				const body = (await reused.json()) as { error: { code: string } };
				expect(body.error.code).toBe("IDEMPOTENCY_KEY_REUSED");
				await c.check();
			});

			test("concurrent duplicates spend once", async () => {
				const key = randomUUID();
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

	test("parallel vote creations with distinct keys and one ticket → one vote", async () => {
		const user = await makeUser({ tickets: 1 });
		const responses = await Promise.all(
			Array.from({ length: 4 }, (_, i) =>
				call("POST", "/votes", user, {
					body: { options: ["a"], title: `q${i}` },
					key: randomUUID(),
				})
			)
		);
		const codes = responses.map((r) => r.status).sort();
		expect(codes).toEqual([201, 400, 400, 400]);
		const rejected = responses.find((r) => r.status === 400);
		const body = (await rejected?.json()) as { error: { code: string } };
		expect(body.error.code).toBe("NO_VOTING_TICKETS");
		expect(await VoteModel.countDocuments({ userId: user.id })).toBe(1);
		expect(await ticketsOf(user)).toBe(0);
	});

	test("parallel normal ballots with distinct keys pay once", async () => {
		const vote = await seedVote({ maxReward: 100, minReward: 100 });
		const user = await makeUser();
		const responses = await Promise.all(
			Array.from({ length: 4 }, () =>
				call("POST", `/votes/${vote.id}/ballots`, user, {
					body: { optionIds: [vote.options[1]] },
					key: randomUUID(),
				})
			)
		);
		expect(responses.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
		const conflict = responses.find((r) => r.status === 409);
		const body = (await conflict?.json()) as { error: { code: string } };
		expect(body.error.code).toBe("ALREADY_VOTED");
		expect(await creditsOf(user)).toBe(100);
	});

	test("the idempotency key is stored on the created vote", async () => {
		const user = await makeUser({ tickets: 1 });
		const key = randomUUID();
		const res = await call("POST", "/votes", user, {
			body: { options: ["a"], title: "keyed" },
			key,
		});
		const { id } = (await res.json()) as { id: string };
		expect((await VoteModel.findById(id).lean())?.requestId).toBe(key);
	});
});

describe("workshop lists over HTTP", () => {
	test("my votes and comments are cursor paginated", async () => {
		const user = await makeUser({ tickets: 3 });
		for (const title of ["one", "two", "three"]) {
			// biome-ignore lint/performance/noAwaitInLoops: creation order defines the cursor order
			await call("POST", "/votes", user, {
				body: { options: ["a"], title },
				key: randomUUID(),
			});
		}
		const first = (await (
			await call("GET", "/votes/mine?limit=2", user)
		).json()) as { items: { title: string }[]; nextCursor: string | null };
		expect(first.items.map((v) => v.title)).toEqual(["three", "two"]);
		expect(first.nextCursor).toBeString();
		const second = (await (
			await call("GET", `/votes/mine?limit=2&cursor=${first.nextCursor}`, user)
		).json()) as { items: { title: string }[]; nextCursor: string | null };
		expect(second.items.map((v) => v.title)).toEqual(["one"]);
		expect(second.nextCursor).toBeNull();

		const vote = await seedVote();
		for (const message of ["c1", "c2", "c3"]) {
			// biome-ignore lint/performance/noAwaitInLoops: creation order defines the cursor order
			const res = await call("POST", `/votes/${vote.id}/comments`, user, {
				body: { message },
				key: randomUUID(),
			});
			expect(res.status).toBe(201);
		}
		const page = (await (
			await call("GET", `/votes/${vote.id}/comments?limit=2`, null)
		).json()) as { items: { messageHtml: string }[]; nextCursor: string };
		expect(page.items).toHaveLength(2);
		expect(page.items[0]?.messageHtml).toContain("c1");
		const rest = (await (
			await call(
				"GET",
				`/votes/${vote.id}/comments?limit=2&cursor=${page.nextCursor}`,
				null
			)
		).json()) as { items: { messageHtml: string }[]; nextCursor: null };
		expect(rest.items[0]?.messageHtml).toContain("c3");
		expect(rest.nextCursor).toBeNull();
	});

	test("errors use the standard shape with the domain code", async () => {
		const res = await call(
			"GET",
			`/votes/${new mongoose.Types.ObjectId()}`,
			null
		);
		expect(res.status).toBe(404);
		expect(await res.json()).toEqual({
			error: {
				code: "NOT_FOUND",
				message: "Vote not found",
				requestId: res.headers.get("x-request-id"),
			},
		});
	});
});
