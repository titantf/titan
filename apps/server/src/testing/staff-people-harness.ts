// Shared harness of the staff "People" route tests (routes/admin/people.routes.test.ts,
// routes/commerce/subscribers*.routes.test.ts): the real app on the test
// database, users of every role with a session cookie, and request helpers.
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

export const DAY_MS = 86_400_000;

/** `days` from now (negative = in the past). */
export const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

export interface TestUser {
	cookie: string;
	id: string;
	name: string;
	steamId: string;
}

let seq = 0;

/** A user with a profile and a signed session cookie. */
export async function makeUser(role: string, name?: string): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_200_000_000n + BigInt(seq));
	const display = name ?? `${role}-${seq}`;
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: display,
			role,
		},
		{ method: "admin" }
	);
	await db.UserModel.updateOne({ _id: user.id }, { $set: { steamId } });
	await db.ProfileModel.create({ name: display, steamId, userId: user.id });
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		name: display,
		steamId,
	};
}

/** Request as `user` (none = signed out). `key` is the Idempotency-Key. */
export const call = (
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

export const errorCode = async (res: Response) =>
	((await res.json()) as { error?: { code?: string } }).error?.code;

export const setPlus = (user: TestUser, plusUntil: Date) =>
	db.ProfileModel.updateOne({ userId: user.id }, { $set: { plusUntil } });

export const plusOf = async (user: TestUser) =>
	(await db.ProfileModel.findOne({ userId: user.id }).lean())?.plusUntil ??
	null;

/** A player with Titan Plus until `days` from now (negative = ended). */
export async function subscriber(name: string, days: number) {
	const user = await makeUser("user", name);
	await setPlus(user, inDays(days));
	return user;
}

/** Give `target` the moderator role through the real team route (as `root`). */
export const makeModerator = (
	root: TestUser,
	target: TestUser,
	expiresAt?: Date
) =>
	call("PUT", `/api/admin/staff/${target.id}`, {
		body: {
			expiresAt: expiresAt?.toISOString(),
			flags: "abcfjkot:80",
			nickname: `${target.name} nick`,
			role: "mod",
		},
		key: randomUUID(),
		user: root,
	});

export interface Cast {
	admin: TestUser;
	member: TestUser;
	mod: TestUser;
	root: TestUser;
}

/** Clean, indexed database plus a moderator, an admin, a root and a player. */
export async function setUpCast(): Promise<Cast> {
	await resetTestDatabase();
	await Promise.all(
		[
			db.UserModel,
			db.ProfileModel,
			db.IdempotencyRecordModel,
			db.RoleGrantModel,
			db.DonationModel,
			db.PlusSubscriptionModel,
		].map((m) => m.init())
	);
	return {
		admin: await makeUser("admin"),
		member: await makeUser("user"),
		mod: await makeUser("mod"),
		root: await makeUser("root"),
	};
}

export async function tearDown(): Promise<void> {
	await clearTestDatabase();
	await db.mongoose.disconnect();
}
