// Shared harness of the staff events and news route tests
// (routes/events/staff-events*.test.ts, routes/social/staff-news.test.ts): the
// real app on the test database, users of any role with a session cookie, and
// small request helpers. Importing it gives the file a clean database.
import { createHmac, randomUUID } from "node:crypto";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "./db";
import { setTestEnv } from "./test-env";

setTestEnv({ DATABASE_URL: SERVER_TEST_DB_URL, JOBS_ENABLED: "false" });

export const db = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");

export const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

export interface TestUser {
	cookie: string;
	id: string;
	/** Profile name, as the staff log and the lists show it. */
	name: string;
	steamId: string;
}

let n = 0;

/** A user with a profile and a signed session cookie. */
export async function makeUser(role = "user"): Promise<TestUser> {
	n += 1;
	const steamId = `765611980000${String(80_000 + n)}`;
	const name = `${role}-${n}`;
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name,
			role,
			steamId,
		},
		{ method: "admin" }
	);
	await db.ProfileModel.create({ name, steamId, userId: user.id });
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		name,
		steamId,
	};
}

/**
 * Request `path` (from /api on) as `user`; null = signed out. Every mutation
 * carries a fresh Idempotency-Key and a JSON body (`{}` when none is given).
 */
export const call = (
	method: string,
	path: string,
	user: TestUser | null,
	body?: unknown
) => {
	const headers: Record<string, string> = { origin: ORIGIN };
	if (user) {
		headers.cookie = user.cookie;
	}
	if (method !== "GET") {
		headers["idempotency-key"] = randomUUID();
		headers["content-type"] = "application/json";
	}
	return app.request(path, {
		body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
		headers,
		method,
	});
};

export const errorCode = async (res: Response) =>
	((await res.json()) as { error?: { code?: string } }).error?.code;

/** Every staff log row, oldest first. */
export const staffLogs = () =>
	db.ServerLogModel.find({}).sort({ _id: 1 }).lean();

export async function tearDown(): Promise<void> {
	await clearTestDatabase();
	await db.mongoose.disconnect();
}
