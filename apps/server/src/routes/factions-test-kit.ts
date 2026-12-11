// Shared setup of the /api/factions HTTP tests (factions.test.ts,
// factions-ranks.test.ts): the test database, signed-in users with a
// profile, a request helper that adds an Idempotency-Key to mutations, and
// faction builders. Import it before anything that loads @hype/db.
import { afterAll, beforeAll, beforeEach, expect } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import { clearTestDatabase, SERVER_TEST_DB_URL } from "../testing/db";
import { setTestEnv } from "../testing/test-env";

setTestEnv({
	DATABASE_URL: SERVER_TEST_DB_URL,
	// Factions are held off by default (lib/feature-gate.ts); these suites test them on.
	FACTIONS_API_ENABLED: "true",
	JOBS_ENABLED: "false",
});

export const {
	FactionMemberModel,
	FactionModel,
	FactionPendingModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
	ServerPlaytimeModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
export const { clearCache } = await import("../services/stats/cache");

export const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
/**
 * The slash of a path that is only "/" (or "/?query"): "/" is the collection
 * itself. Hono routes are strict about a trailing slash, and clients call
 * /api/factions, not /api/factions/.
 */
const COLLECTION_SLASH = /^\/(?=\?|$)/u;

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
	const url = `/api/factions${path.replace(COLLECTION_SLASH, "")}`;
	return app.request(url, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

export const errorCode = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

let tagSeq = 0;
/** A fresh valid tag + name per faction (tests share the database). */
export function nextIds() {
	tagSeq += 1;
	return { name: `Squad ${tagSeq}`, tag: `T${tagSeq}` };
}

export async function createFaction(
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
	const body = (await res.json()) as { faction: { id: string; tag: string } };
	return body.faction;
}

/** Owner + officer + member in one open faction. */
export async function crew() {
	const owner = await makeUser();
	const officer = await makeUser();
	const member = await makeUser();
	const faction = await createFaction(owner);
	expect((await call("POST", `/${faction.tag}/join`, officer)).status).toBe(
		200
	);
	expect((await call("POST", `/${faction.tag}/join`, member)).status).toBe(200);
	const promote = await call(
		"PUT",
		`/${faction.tag}/members/${officer.id}/rank`,
		owner,
		{ body: { rank: "officer" } }
	);
	expect(promote.status).toBe(200);
	return { faction, member, officer, owner };
}

export const rankOf = async (u: TestUser) =>
	(
		await FactionMemberModel.findOne({ userId: u.id }).lean<{
			rank: string;
		}>()
	)?.rank ?? null;

beforeAll(async () => {
	await mongoose.connection.asPromise();
}, 60_000);

beforeEach(() => {
	clearCache("factions:");
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);
