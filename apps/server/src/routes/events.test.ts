// HTTP tests for /api/events mutations: every mutation requires an
// Idempotency-Key, an exact replay returns the stored response, concurrent
// duplicates apply once (RSVP counters, event creation) and service errors keep
// their domain codes.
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
	EventFeeSettingsModel,
	EventModel,
	EventRegistrationModel,
	mongoose,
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
	const steamId = `765611980000${String(40_000 + n)}`;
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
	return app.request(`/api/events${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

/** A public event that accepts RSVPs (created by a moderator). */
async function publicEvent(): Promise<string> {
	const event = await EventModel.create({
		canRegister: true,
		endAt: hours(3),
		pending: false,
		startAt: hours(2),
		title: "Public",
	});
	return String(event._id);
}

const rsvpCounts = async (id: string) =>
	(await EventModel.findById(id).lean())?.rsvpCounts;

beforeAll(async () => {
	await mongoose.connection.asPromise();
	// The event fee has its own tests (./events/event-fee.test.ts).
	await EventFeeSettingsModel.create({ gems: 0 });
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

interface MutationCase {
	body?: unknown;
	check: () => Promise<void>;
	method: string;
	path: string;
	status: number;
	user: TestUser;
}

const MUTATIONS: Record<string, () => Promise<MutationCase>> = {
	"create event": async () => {
		const user = await makeUser();
		return {
			body: { endAt: hours(5), startAt: hours(4), title: "Mine" },
			check: async () => {
				expect(await EventModel.countDocuments({ hostId: user.id })).toBe(1);
			},
			method: "POST",
			path: "",
			status: 201,
			user,
		};
	},
	rsvp: async () => {
		const id = await publicEvent();
		const user = await makeUser();
		return {
			body: { response: "yes" },
			check: async () => {
				expect(
					await EventRegistrationModel.countDocuments({ eventId: id })
				).toBe(1);
				expect(await rsvpCounts(id)).toEqual({ maybe: 0, no: 0, yes: 1 });
			},
			method: "PUT",
			path: `/${id}/rsvp`,
			status: 200,
			user,
		};
	},
};

describe("events mutations over HTTP", () => {
	for (const [name, setup] of Object.entries(MUTATIONS)) {
		describe(name, () => {
			// Fixtures are built in a hook, not in the timed test body.
			let c: MutationCase;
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

			test("concurrent duplicates apply once", async () => {
				const key = randomUUID();
				// ≤ 4: event creation is rate limited to 5 per hour per user.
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

	test("parallel RSVP changes with distinct keys keep counters consistent", async () => {
		const id = await publicEvent();
		const user = await makeUser();
		const responses = await Promise.all(
			["yes", "maybe", "no", "yes", "maybe"].map((response) =>
				call("PUT", `/${id}/rsvp`, user, {
					body: { response },
					key: randomUUID(),
				})
			)
		);
		for (const r of responses) {
			expect(r.status).toBe(200);
		}
		const reg = await EventRegistrationModel.findOne({ eventId: id }).lean();
		const counts = await rsvpCounts(id);
		expect(counts && counts.yes + counts.maybe + counts.no).toBe(1);
		expect(counts?.[reg?.response as "yes" | "maybe" | "no"]).toBe(1);
	});

	test("an event that is over takes no answers and keeps the ones it has", async () => {
		const id = await publicEvent();
		const user = await makeUser();
		const answer = (response: string | null) =>
			call("PUT", `/${id}/rsvp`, user, {
				body: { response },
				key: randomUUID(),
			});
		expect((await answer("yes")).status).toBe(200);
		const before = await EventRegistrationModel.findOne({ eventId: id }).lean();
		await EventModel.updateOne(
			{ _id: id },
			{ $set: { endAt: hours(-1), startAt: hours(-2) } }
		);
		for (const response of ["yes", "maybe", null]) {
			// biome-ignore lint/performance/noAwaitInLoops: one answer after the other
			const late = await answer(response);
			expect(late.status).toBe(409);
			expect(
				((await late.json()) as { error: { code: string } }).error.code
			).toBe("REGISTRATION_CLOSED");
		}
		const after = await EventRegistrationModel.findOne({ eventId: id }).lean();
		expect(after).toEqual(before);
		expect(await rsvpCounts(id)).toEqual({ maybe: 0, no: 0, yes: 1 });
	});

	test("domain errors keep their code (no adapter collapses them)", async () => {
		const event = await EventModel.create({
			canRegister: false,
			endAt: hours(3),
			pending: false,
			startAt: hours(2),
			title: "Closed",
		});
		const user = await makeUser();
		const closed = await call("PUT", `/${event._id}/rsvp`, user, {
			body: { response: "yes" },
			key: randomUUID(),
		});
		expect(closed.status).toBe(409);
		expect(
			((await closed.json()) as { error: { code: string } }).error.code
		).toBe("REGISTRATION_CLOSED");
		const stranger = await makeUser();
		const forbidden = await call("PATCH", `/${event._id}`, stranger, {
			body: { endAt: hours(3), startAt: hours(2), title: "Hijack" },
			key: randomUUID(),
		});
		expect(forbidden.status).toBe(403);
		expect(
			((await forbidden.json()) as { error: { code: string } }).error.code
		).toBe("FORBIDDEN");
	});
});
