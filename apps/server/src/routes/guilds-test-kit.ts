// Shared setup of the /api/guilds HTTP tests (guilds.test.ts,
// guilds-ranks.test.ts): the test database, signed-in users with a profile,
// a request helper that adds an Idempotency-Key to mutations, and guild
// builders. Import it before anything that loads @hype/db.
import { afterAll, beforeAll, beforeEach, expect } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../testing/db";
import { setTestEnv } from "../testing/test-env";

setTestEnv({ DATABASE_URL: SERVER_TEST_DB_URL, JOBS_ENABLED: "false" });
// /api/guilds is held off by default (lib/feature-gate.ts); these suites test it on.
setTestEnv({ GUILDS_API_ENABLED: "true" });

export const db = await import("@hype/db");
const { GuildMemberModel, mongoose, ProfileModel } = db;
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
export const { clearCache } = await import("../services/stats/cache");

export const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

export interface TestUser {
	cookie: string;
	id: string;
	name: string;
	steamId: string;
}

let n = 0;

export async function makeUser({
	role = "user",
	score = 0,
}: {
	role?: string;
	score?: number;
} = {}): Promise<TestUser> {
	n += 1;
	const steamId = `765611980000${String(40_000 + n)}`;
	const name = `${role}${n}`;
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name,
			role,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({ name, score, steamId, userId: user.id });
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

export const call = (
	method: string,
	path: string,
	user: TestUser | null,
	{ body, key }: { body?: unknown; key?: string | null } = {}
) => {
	const headers: Record<string, string> = { origin: ORIGIN };
	if (user) {
		headers.cookie = user.cookie;
	}
	// Mutations carry a fresh key unless the test passes one (or null: none).
	const idem = key === undefined && method !== "GET" ? randomUUID() : key;
	if (idem) {
		headers["idempotency-key"] = idem;
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	// "/" is the collection itself: `/api/guilds`, not `/api/guilds/` (strict routing).
	const url = `/api/guilds${path === "/" || path.startsWith("/?") ? path.slice(1) : path}`;
	return app.request(url, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

export const errorCode = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

let tagSeq = 0;
/** A fresh valid tag + name per guild (tests share the database). */
function nextIds() {
	tagSeq += 1;
	return { name: `Squad ${tagSeq}`, tag: `T${tagSeq}` };
}

export async function createGuild(
	owner: TestUser,
	extra: Record<string, unknown> = {}
): Promise<{ id: string; tag: string }> {
	const ids = nextIds();
	const res = await call("POST", "/", owner, {
		body: {
			color: "#3b82f6",
			emblem: "shield",
			joinMode: "open",
			...ids,
			...extra,
		},
	});
	expect(res.status).toBe(201);
	const body = (await res.json()) as { guild: { id: string; tag: string } };
	return body.guild;
}

/** Owner + officer + member in one open guild. */
export async function crew() {
	const owner = await makeUser();
	const officer = await makeUser();
	const member = await makeUser();
	const guild = await createGuild(owner);
	expect((await call("POST", `/${guild.tag}/join`, officer)).status).toBe(200);
	expect((await call("POST", `/${guild.tag}/join`, member)).status).toBe(200);
	const promote = await call(
		"PUT",
		`/${guild.tag}/members/${officer.id}/rank`,
		owner,
		{ body: { rank: "officer" } }
	);
	expect(promote.status).toBe(200);
	return { guild, member, officer, owner };
}

export const rankOf = async (u: TestUser) =>
	(
		await GuildMemberModel.findOne({ userId: u.id }).lean<{
			rank: string;
		}>()
	)?.rank ?? null;

/** Database hooks every guilds test file registers once. */
export function registerGuildTestDb(): void {
	beforeAll(async () => {
		await mongoose.connection.asPromise();
	}, 60_000);

	beforeEach(() => {
		clearCache("guilds:");
	});

	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	}, 60_000);
}
