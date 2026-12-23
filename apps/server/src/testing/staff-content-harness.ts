// Shared harness of the staff content route tests (routes/social/staff-content*.test.ts,
// routes/forum/staff-forum*.test.ts): the real app on the test database, users
// of every role with a session cookie, and small request helpers.
import { createHmac, randomUUID } from "node:crypto";

import { clearTestDatabase, resetTestDatabase, SERVER_TEST_DB_URL } from "./db";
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
	steamId: string;
}

let n = 0;

/** A user with a profile and a signed session cookie. */
export async function makeUser(role = "user"): Promise<TestUser> {
	n += 1;
	const steamId = `765611980000${String(60_000 + n)}`;
	const ctx = await auth.$context;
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
	await db.ProfileModel.create({
		name: `${role}-${n}`,
		steamId,
		userId: user.id,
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

/** Request as `user` (null = signed out). Mutations carry a fresh Idempotency-Key. */
export const call = (
	method: string,
	path: string,
	user?: TestUser | null,
	body?: unknown
) =>
	app.request(path, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers: {
			origin: ORIGIN,
			...(user ? { cookie: user.cookie } : {}),
			...(body === undefined ? {} : { "content-type": "application/json" }),
			...(method === "GET" ? {} : { "idempotency-key": randomUUID() }),
		},
		method,
	});

/** JSON body of a request that must answer 200. */
export async function getJson<T>(path: string, user: TestUser | null) {
	const res = await call("GET", path, user);
	if (res.status !== 200) {
		throw new Error(`GET ${path} answered ${res.status}`);
	}
	return (await res.json()) as T;
}

export const codeOf = async (res: Response) =>
	((await res.json()) as { error?: { code?: string } }).error?.code;

export const oid = (id: string) => new db.mongoose.Types.ObjectId(id);

export const newId = () => String(new db.mongoose.Types.ObjectId());

/** Team XP pay notes (services/admin-xp) are logged beside the action. */
const TEAM_XP_LINE = / team XP: /;

/** Staff log rows written by `actor` whose message matches (not team XP notes). */
export const logged = (actor: TestUser, pattern: RegExp) =>
	db.ServerLogModel.countDocuments({
		actorId: actor.id,
		message: { $not: TEAM_XP_LINE, $regex: pattern },
	});

export interface Cast {
	admin: TestUser;
	alice: TestUser;
	bob: TestUser;
	mod: TestUser;
	mod2: TestUser;
	root: TestUser;
}

/** Clean database plus two players, two moderators, an admin and a root. */
export async function setUpCast(): Promise<Cast> {
	await resetTestDatabase();
	const alice = await makeUser();
	const bob = await makeUser();
	const mod = await makeUser("mod");
	const mod2 = await makeUser("mod");
	const admin = await makeUser("admin");
	const root = await makeUser("root");
	return { admin, alice, bob, mod, mod2, root };
}

export async function tearDown(): Promise<void> {
	await clearTestDatabase();
	await db.mongoose.disconnect();
}
