// Shared harness of the progression route suites (progression-routes.test.ts,
// progression-contracts-admin.test.ts): the routes mounted on a bare Hono app
// with a test user header, the database lifecycle, players and the request
// helper that sends an Idempotency-Key unless told not to.
import { afterAll, beforeAll, setDefaultTimeout } from "bun:test";

import {
	IdempotencyRecordModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	QuestModel,
} from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { setTestEnv } from "../../testing/test-env";

const DB_URL = SERVER_TEST_DB_URL;

// The server modules read DATABASE_URL on import.
setTestEnv({ DATABASE_URL: DB_URL, JOBS_ENABLED: "false" });
const { onError } = await import("../../lib/http");
const { progressionRoutes } = await import("../progression");

export type Oid = mongoose.Types.ObjectId;
let seq = 0;

export async function makeUser(extra: Record<string, unknown> = {}) {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	await ProfileModel.create({
		steamId: String(76_561_198_200_000_000n + BigInt(seq)),
		userId,
		...extra,
	});
	return userId;
}

export const gemsOf = async (userId: Oid) =>
	(await ProfileModel.findOne({ userId }).lean())?.gems ?? 0;

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	c.set(
		"user",
		id
			? ({
					id,
					role: c.req.header("x-test-role") ?? "user",
				} as unknown as NonNullable<AppEnv["Variables"]["user"]>)
			: null
	);
	await next();
});
app.route("/api/progression", progressionRoutes);
app.onError(onError);

export function send(
	method: "GET" | "POST" | "PATCH" | "PUT",
	path: string,
	user: Oid,
	body: unknown,
	{
		key = crypto.randomUUID(),
		role = "user",
	}: { key?: string | null; role?: string } = {}
) {
	const headers: Record<string, string> = {
		"content-type": "application/json",
		"x-test-role": role,
		"x-test-user": String(user),
	};
	if (key) {
		headers["idempotency-key"] = key;
	}
	return app.request(`/api/progression${path}`, {
		body: method === "GET" ? undefined : JSON.stringify(body),
		headers,
		method,
	});
}

export const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

/** Connects, resets the database and the indexes the claims rely on (register at the top level). */
export function setupProgressionRoutes(): void {
	setDefaultTimeout(60_000);

	beforeAll(async () => {
		if (mongoose.connection.readyState !== 1) {
			await mongoose.connect(DB_URL);
		}
		await resetTestDatabase();
		await Promise.all(
			[IdempotencyRecordModel, LedgerEntryModel, ProfileModel, QuestModel].map(
				(m) => m.init()
			)
		);
	});

	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	});
}
