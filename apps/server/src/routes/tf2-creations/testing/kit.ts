// Shared harness of the creations HTTP suites (*.routes.test.ts): the real
// app over the fixture item catalog, signed-in users, a request helper that
// sends Origin and Idempotency-Key like the web client, and the helpers that
// use up a rate limit window or save a loadout. Test-only; never imported by
// the app.
import { afterAll, beforeAll, expect } from "bun:test";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { TF2_CREATIONS_API_PATH } from "@hype/contracts/tf2-creations/common";
import type { Loadout } from "@hype/contracts/tf2-creations/loadout";
import { loadoutContract } from "@hype/contracts/tf2-creations/loadout";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { setTestEnv } from "../../../testing/test-env";

/** The item catalog the loadout check reads in these suites. */
const CATALOG_DIR = join(
	import.meta.dir,
	"../../../services/tf2/creations/testing/catalog"
);

setTestEnv({
	DATABASE_URL: SERVER_TEST_DB_URL,
	JOBS_ENABLED: "false",
	TF2_CATALOG_DIR: CATALOG_DIR,
});

export const db = await import("@hype/db");
const { createApp } = await import("../../../app");
const { auth } = await import("../../../services");
const { ENV } = await import("../../../env.server");
const { memoryRateLimits } = await import("../../../lib/rate-limit");
const { sessionUserFactory } = await import("../../../testing/session-users");
const { creationRateLimits } = await import("../limits");

export type { SessionUser } from "../../../testing/session-users";

type SessionUser = import("../../../testing/session-users").SessionUser;

export type Detail = Loadout["Detail"];
export type Page = Loadout["Page"];
export type Summary = Loadout["Summary"];

export const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
export const SLUG = /^[0-9A-Za-z]{10}$/u;
export const OBJECT_ID = /^[0-9a-f]{24}$/u;
/** A well formed slug no loadout has. */
export const NO_SUCH_SLUG = "AAAAAAAAAA";

/** Stock Scout weapons (all in the fixture catalog): the loadout most suites save. */
export const STOCK_SCOUT_PAYLOAD: Loadout["Payload"] = {
	class: "scout",
	held: "primary",
	items: [
		{ defindex: 13, slot: "primary" },
		{ defindex: 23, slot: "secondary" },
		{ defindex: 0, slot: "melee" },
	],
	schemaVersion: 1,
};

/** A stock Soldier loadout, for the class filter. */
export const SOLDIER_PAYLOAD: Loadout["Payload"] = {
	class: "soldier",
	held: "primary",
	items: [{ defindex: 18, slot: "primary" }],
	schemaVersion: 1,
};

export const app = createApp();
export const LIMITS = creationRateLimits("loadout");
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const BASE = `${TF2_CREATIONS_API_PATH}/${loadoutContract.path}`;

const newUser = sessionUserFactory(
	{ auth, secret: ENV.BETTER_AUTH_SECRET },
	// This suite's own block of Steam ids.
	{ steamIdBase: 76_561_198_530_000_000n }
);

/** A signed-in player. */
export const makeUser = (): Promise<SessionUser> => newUser("user");

export interface CallOptions {
	body?: unknown;
	/** null sends no Idempotency-Key; a string sends that one. */
	key?: string | null;
	/** A body sent as it is, with this content type. */
	raw?: { text: string; type: string };
}

/** A request to the loadouts; `path` is below /api/tf2/creations/loadouts. */
export async function call(
	method: string,
	path: string,
	user: SessionUser | null = null,
	{ body, key, raw }: CallOptions = {}
): Promise<Response> {
	const headers: Record<string, string> = { origin: ORIGIN };
	if (user) {
		headers.cookie = user.cookie;
	}
	const idem = key === undefined && method !== "GET" ? randomUUID() : key;
	if (idem) {
		headers["idempotency-key"] = idem;
	}
	let payload: string | undefined;
	if (raw) {
		headers["content-type"] = raw.type;
		payload = raw.text;
	} else if (body !== undefined) {
		headers["content-type"] = "application/json";
		payload = JSON.stringify(body);
	}
	return await app.request(`${BASE}${path}`, {
		body: payload,
		headers,
		method,
	});
}

export interface ErrorBody {
	error: {
		code: string;
		/** `issues` of a catalog refusal; a schema refusal lists messages per field. */
		details?: {
			fieldErrors?: Record<string, string[]>;
			formErrors?: string[];
			issues?: { message: string; path: string }[];
		};
		message: string;
		requestId?: string;
	};
}

/**
 * Asserts an error answer: its status and code. Answers the error without
 * its request id, which differs on every request, so two answers compare.
 */
export async function expectError(
	res: Response,
	status: number,
	code: string
): Promise<Omit<ErrorBody["error"], "requestId">> {
	const { error } = (await res.json()) as ErrorBody;
	expect([res.status, error.code]).toEqual([status, code]);
	const { requestId: _requestId, ...rest } = error;
	return rest;
}

/** The parsed body of an answer that must have `status`. */
export async function ok<T>(res: Response, status = 200): Promise<T> {
	if (res.status !== status) {
		throw new Error(
			`expected ${status}, got ${res.status}: ${await res.text()}`
		);
	}
	return (await res.json()) as T;
}

/**
 * Uses up `user`'s whole window of one of the kind's limits, so the next
 * request of that bucket answers 429 RATE_LIMITED.
 */
export async function exhaustLimit(
	name: keyof typeof LIMITS,
	user: SessionUser
): Promise<void> {
	const { key, max, store, windowMs } = LIMITS[name];
	const bucket = `${key}:u:${user.id}`;
	if (store === "memory") {
		for (let hit = 0; hit < max; hit += 1) {
			memoryRateLimits.hit(bucket, windowMs);
		}
		return;
	}
	await db.RateLimitModel.updateOne(
		{ key: bucket },
		{ $set: { count: max, resetAt: new Date(Date.now() + windowMs) } },
		{ upsert: true }
	);
}

/** A loadout body; `payload` and the rest override the stock Scout one. */
export const loadoutInput = (
	extra: Partial<Loadout["CreateInput"]> = {}
): Loadout["CreateInput"] => ({
	name: "Stock Scout",
	payload: STOCK_SCOUT_PAYLOAD,
	visibility: "public",
	...extra,
});

/** Saves a loadout of `owner` and answers it as the API did. */
export async function saveLoadout(
	owner: SessionUser,
	extra: Partial<Loadout["CreateInput"]> = {}
): Promise<Detail> {
	return ok<Detail>(
		await call("POST", "", owner, { body: loadoutInput(extra) }),
		201
	);
}

/**
 * The whole answer for a loadout `owner` just saved with `loadoutInput()`, for
 * `toEqual`; `extra` overrides fields.
 */
export function detailShape(
	owner: SessionUser,
	extra: Partial<Detail> = {}
): Detail {
	const shape: Record<keyof Detail, unknown> = {
		createdAt: expect.stringMatching(ISO),
		forkedFrom: null,
		id: expect.stringMatching(OBJECT_ID),
		kind: "loadout",
		name: "Stock Scout",
		owner: {
			avatar: expect.any(String),
			id: owner.id,
			name: owner.name,
			steamId: owner.steamId,
		},
		payload: STOCK_SCOUT_PAYLOAD,
		saveCount: 0,
		savedByMe: false,
		slug: expect.stringMatching(SLUG),
		updatedAt: expect.stringMatching(ISO),
		visibility: "public",
		...extra,
	};
	// The asymmetric matchers stand in for the generated values; `toEqual` takes
	// them in place of a `Detail`.
	return shape as Detail;
}

/** The list row of a loadout the API answered in full; `extra` overrides fields. */
export function summaryOf(
	detail: Detail,
	extra: Partial<Summary> = {}
): Summary {
	const { savedByMe: _savedByMe, ...summary } = detail;
	return { ...summary, ...extra };
}

/** Adds `slug` to the user's saved list. */
export async function saveToList(
	user: SessionUser,
	slug: string
): Promise<void> {
	await ok(await call("PUT", `/${slug}/save`, user));
}

/** Every stored creation and save goes, so a list test sees only its own. */
export async function clearCreations(): Promise<void> {
	await Promise.all([
		db.Tf2CreationModel.deleteMany({}),
		db.Tf2CreationSaveModel.deleteMany({}),
	]);
}

/** Marks the user banned, as staff do. */
export async function ban(user: SessionUser): Promise<void> {
	await db.UserModel.updateOne({ _id: user.id }, { $set: { banned: true } });
}

/** Database hooks every creations suite registers once. */
export function registerCreationsSuite(): void {
	beforeAll(async () => {
		await resetTestDatabase();
	}, 60_000);

	afterAll(async () => {
		await clearTestDatabase();
		await db.mongoose.disconnect();
	}, 60_000);
}
