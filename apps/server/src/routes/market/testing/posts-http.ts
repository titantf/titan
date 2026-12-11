// Shared harness of the trade post HTTP suites (posts*.routes.test.ts): the
// real app, users with a session cookie and a role, and a request helper that
// sends the Origin and Idempotency-Key headers like the web client.
// Test-only; never imported by the app.
import { afterAll, beforeAll, expect } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { setTestEnv } from "../../../testing/test-env";

setTestEnv({ DATABASE_URL: SERVER_TEST_DB_URL, JOBS_ENABLED: "false" });

const {
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../../app");
const { auth } = await import("../../../services");
const { ENV } = await import("../../../env.server");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

/** Every test user's trade URL secret: no trade post response may contain it. */
export const SECRET = "Zq9Xw7Vu";

export interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

export interface ErrorBody {
	error: { code: string; message: string };
}

export interface PostBody {
	closedReason: string | null;
	code: string;
	has: { credits: number; items: { inventoryItemId: string }[] };
	id: string;
	offerCount: number | null;
	status: string;
	user: Record<string, unknown>;
	wants: { amount: number | null; kind: string }[];
}

/** A session cookie for `userId` (signed like Better Auth signs it). */
export async function sessionCookie(userId: string): Promise<string> {
	const ctx = await auth.$context;
	const session = await ctx.internalAdapter.createSession(userId);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`;
}

let seq = 0;
export async function makeUser(
	role = "user",
	balances: { credits?: number; gems?: number } = {}
): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `poster-${seq}`,
			role,
		},
		{ method: "admin" }
	);
	await UserModel.updateOne({ _id: user.id }, { $set: { steamId } });
	await ProfileModel.create({
		credits: balances.credits ?? 0,
		gems: balances.gems ?? 0,
		name: `poster-${seq}`,
		secretKey: SECRET,
		steamId,
		userId: user.id,
	});
	return { cookie: await sessionCookie(user.id), id: user.id, steamId };
}

/** Request `/api<path>`. Mutations get a fresh Idempotency-Key unless `key` is given (null: none). */
export const call = (
	method: string,
	path: string,
	{
		body,
		key,
		user,
	}: { body?: unknown; key?: string | null; user?: TestUser } = {}
) => {
	const headers: Record<string, string> = { origin: ORIGIN };
	if (user) {
		headers.cookie = user.cookie;
	}
	const idemKey = key === undefined ? randomUUID() : key;
	if (method !== "GET" && idemKey) {
		headers["idempotency-key"] = idemKey;
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	return app.request(`/api${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

export const codeOf = async (res: Response) =>
	((await res.json()) as ErrorBody).error.code;

/** A new catalogue item in the user's inventory: `inv` is the inventory row id. */
export async function ownItem(user: TestUser, name = "Route Hat") {
	const item = await StoreItemModel.create({
		name,
		price: 1000,
		quality: "Unusual",
	});
	const row = await InventoryItemModel.create({
		itemId: item._id,
		steamId: user.steamId,
		userId: user.id,
	});
	return { inv: String(row._id), item: String(item._id) };
}

/** Create a post over HTTP with one item of the user's on its Has side. */
export async function makePost(
	user: TestUser,
	body: Record<string, unknown> = {}
) {
	const hat = await ownItem(user);
	const res = await call("POST", "/market/posts", {
		body: { hasItems: [hat.inv], wants: [{ kind: "offers" }], ...body },
		user,
	});
	expect(res.status).toBe(201);
	return { hat, post: (await res.json()) as PostBody };
}

/** Reset the shared test database and build every index before the suite. */
export function setupAppDatabase(): void {
	beforeAll(async () => {
		await resetTestDatabase();
		await Promise.all(
			Object.values(mongoose.models).map((m) => m.createCollection())
		);
		await Promise.all(
			Object.values(mongoose.models).map((m) => m.syncIndexes())
		);
	}, 60_000);

	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	}, 60_000);
}
