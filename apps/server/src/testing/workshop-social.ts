// Shared harness of the workshop votes, favourites and collections HTTP
// tests (routes/workshop-votes.test.ts, routes/workshop-favourites.test.ts,
// routes/workshop-collections.test.ts): the real app, real sessions, the
// shared server test database.
import { createHmac, randomUUID } from "node:crypto";

import { SERVER_TEST_DB_URL } from "./db";
import { setTestEnv } from "./test-env";

setTestEnv({ DATABASE_URL: SERVER_TEST_DB_URL, JOBS_ENABLED: "false" });

/** `@hype/db`, loaded after the test database URL is set. */
export const db = await import("@hype/db");
const { mongoose, ProfileModel, WorkshopSubmissionModel } = db;
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

export interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

let n = 0;

export async function makeUser(role = "user"): Promise<TestUser> {
	n += 1;
	const steamId = `7656119800${String(5_000_000 + n)}`;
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

export const makeUsers = (count: number): Promise<TestUser[]> =>
	Promise.all(Array.from({ length: count }, () => makeUser()));

export interface Reply<T> {
	body: T;
	/** `error.code` of a failed call, else "". */
	code: string;
	status: number;
}

/** One request to /api/workshop<path> as `user` (null = signed out). */
export async function call<T = Record<string, unknown>>(
	method: string,
	path: string,
	user: TestUser | null,
	body?: unknown
): Promise<Reply<T>> {
	const headers: Record<string, string> = { origin: ORIGIN };
	if (user) {
		headers.cookie = user.cookie;
	}
	if (method !== "GET") {
		headers["idempotency-key"] = randomUUID();
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	const res = await app.request(`/api/workshop${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
	const json = (await res.json().catch(() => ({}))) as T & {
		error?: { code?: string };
	};
	return { body: json, code: json.error?.code ?? "", status: res.status };
}

/** A submission written directly (creating one over HTTP needs 10 gems). */
export async function seedSubmission(
	owner: TestUser,
	extra: Record<string, unknown> = {}
): Promise<string> {
	const doc = await WorkshopSubmissionModel.create({
		thumbnail: `https://img.test/${randomUUID()}.png`,
		title: "Seeded submission",
		type: "Other",
		userId: new mongoose.Types.ObjectId(owner.id),
		...extra,
	});
	return String(doc._id);
}

export const oid = (id: string) => new mongoose.Types.ObjectId(id);
