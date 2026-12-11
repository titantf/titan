// Shared harness of the staff Items route tests (routes/inventory/staff-items*.test.ts):
// the real app on the test database, a player and a staff member of every
// role with a session cookie, request helpers and item fixtures.
import { createHmac, randomUUID } from "node:crypto";

import type {
	StaffItemDetail,
	StaffItemSaveResult,
} from "@hype/contracts/staff-items";

import type { StaffItemChangeDoc } from "../services/inventory/staff-items/dto";
import { clearTestDatabase, resetTestDatabase, SERVER_TEST_DB_URL } from "./db";
import { setTestEnv } from "./test-env";

setTestEnv({ DATABASE_URL: SERVER_TEST_DB_URL, JOBS_ENABLED: "false" });

export const db = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");

export const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

export const ITEMS = "/api/inventory/admin/items";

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
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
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

interface CallOptions {
	body?: unknown;
	/** Idempotency-Key; mutations get a fresh one unless `key: false`. */
	key?: string | false;
	user?: TestUser;
}

const MUTATIONS = new Set(["DELETE", "PATCH", "POST", "PUT"]);

/** Request as `user` (none = signed out). */
export const call = (
	method: string,
	path: string,
	{ body, key, user }: CallOptions = {}
) => {
	const headers: Record<string, string> = { origin: ORIGIN };
	if (user) {
		headers.cookie = user.cookie;
	}
	if (MUTATIONS.has(method) && key !== false) {
		headers["idempotency-key"] = key ?? randomUUID();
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

/** Run `fn` for each item, one after another and in order. */
export async function eachInTurn<T>(
	items: readonly T[],
	fn: (item: T) => Promise<unknown>
): Promise<void> {
	for (const item of items) {
		// biome-ignore lint/performance/noAwaitInLoops: requests one after another, in order
		await fn(item);
	}
}

export async function errorOf(res: Response): Promise<{
	code?: string;
	details?: Record<string, unknown>;
	message?: string;
}> {
	return (
		((await res.json()) as { error?: Record<string, unknown> }).error ?? {}
	);
}

export const errorCode = async (res: Response) => (await errorOf(res)).code;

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
			db.StoreItemModel,
			db.StoreItemChangeModel,
			db.InventoryItemModel,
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

let itemSeq = 0;

/** A store item written straight to the database (not through the editor). */
export async function seedItem(
	fields: Record<string, unknown> = {}
): Promise<string> {
	itemSeq += 1;
	const [doc] = await db.StoreItemModel.create([
		{
			name: `Seed Item ${itemSeq}`,
			price: 500,
			quality: "Common",
			type: "Miscellaneous",
			...fields,
		},
	]);
	if (!doc) {
		throw new Error("seedItem: create failed");
	}
	return String(doc._id);
}

/** Put `copies` of an item into a player's backpack. */
export const giveCopies = (user: TestUser, itemId: string, copies = 1) =>
	db.InventoryItemModel.insertMany(
		Array.from({ length: copies }, () => ({
			itemId,
			quantity: 1,
			steamId: user.steamId,
			userId: user.id,
		}))
	);

export async function detailOf(
	id: string,
	user: TestUser
): Promise<StaffItemDetail> {
	const res = await call("GET", `${ITEMS}/${id}`, { user });
	if (res.status !== 200) {
		throw new Error(`detailOf: ${res.status}`);
	}
	return (await res.json()) as StaffItemDetail;
}

/** PATCH as `user`; returns the raw response. */
export const patchItem = (id: string, user: TestUser, body: unknown) =>
	call("PATCH", `${ITEMS}/${id}`, { body, user });

/** POST /items as `user`; returns the raw response. */
export const createItem = (user: TestUser, body: unknown, key?: string) =>
	call("POST", ITEMS, { body, key, user });

export const savedOf = async (res: Response) =>
	(await res.json()) as StaffItemSaveResult;

/** Staff log lines that mention the item id, newest first. */
export async function staffLogFor(itemId: string): Promise<string[]> {
	const rows = await db.ServerLogModel.find({
		message: { $regex: itemId },
	})
		.sort({ _id: -1 })
		.lean();
	return rows.map((row) => row.message);
}

/** History rows of an item, newest first. */
export const changesFor = (itemId: string) =>
	db.StoreItemChangeModel.find({ itemId })
		.sort({ _id: -1 })
		.lean<StaffItemChangeDoc[]>();
