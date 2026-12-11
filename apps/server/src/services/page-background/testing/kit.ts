// Shared harness of the page background HTTP suites
// (routes/page-background*.routes.test.ts): the real app, signed-in users, a
// request helper that sends Origin and Idempotency-Key like the web client,
// and the helpers that upload a picture or use up a rate limit window.
// Test-only; never imported by the app.
import { afterAll, beforeAll, expect } from "bun:test";
import { randomUUID } from "node:crypto";
import type { PageBackgroundSaved } from "@hype/contracts/page-background";
import {
	PAGE_BACKGROUND_FIELD,
	PAGE_BACKGROUND_PATH,
} from "@hype/contracts/page-background";
import { pageBackgroundSavedSchema } from "@hype/contracts/page-background-schemas";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { setTestEnv } from "../../../testing/test-env";

setTestEnv({ DATABASE_URL: SERVER_TEST_DB_URL, JOBS_ENABLED: "false" });

export const db = await import("@hype/db");
const { createApp } = await import("../../../app");
const { auth } = await import("../../../services");
const { ENV } = await import("../../../env.server");
const { memoryRateLimits } = await import("../../../lib/rate-limit");
const { sessionUserFactory } = await import("../../../testing/session-users");
const { PAGE_BACKGROUND_RATE_LIMITS } = await import(
	"../../../routes/page-background"
);

export type SessionUser = import("../../../testing/session-users").SessionUser;

export const app = createApp();
export const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

const newUser = sessionUserFactory(
	{ auth, secret: ENV.BETTER_AUTH_SECRET },
	// This suite's own block of Steam ids.
	{ steamIdBase: 76_561_198_550_000_000n }
);

/** A signed-in player. */
export const makeUser = (): Promise<SessionUser> => newUser("user");

export interface CallOptions {
	/** A multipart body, as the web client sends the picture. */
	form?: FormData;
	/** Extra request headers (these win). */
	headers?: Record<string, string>;
	/** null sends no Idempotency-Key; a string sends that one. */
	key?: string | null;
	/** false sends no Origin, as a cross-site form post would. */
	origin?: boolean;
}

/** A request to /api/page-background. */
export async function call(
	method: string,
	user: SessionUser | null = null,
	{ form, headers: extra = {}, key, origin = true }: CallOptions = {}
): Promise<Response> {
	const headers: Record<string, string> = {};
	if (origin) {
		headers.origin = ORIGIN;
	}
	if (user) {
		headers.cookie = user.cookie;
	}
	const idem = key === undefined && method !== "GET" ? randomUUID() : key;
	if (idem) {
		headers["idempotency-key"] = idem;
	}
	return await app.request(PAGE_BACKGROUND_PATH, {
		body: form,
		headers: { ...headers, ...extra },
		method,
	});
}

/** A form with `bytes` in the picture field, under a file name and type the client chose. */
export function pictureForm(
	bytes: Uint8Array,
	{ name = "holiday.png", type = "image/png" } = {}
): FormData {
	const form = new FormData();
	form.append(PAGE_BACKGROUND_FIELD, new File([bytes], name, { type }));
	return form;
}

/** PUT `bytes` as `user`'s picture. */
export const upload = (
	user: SessionUser | null,
	bytes: Uint8Array,
	options: CallOptions & { name?: string; type?: string } = {}
): Promise<Response> =>
	call("PUT", user, {
		...options,
		form: pictureForm(bytes, options),
	});

/** Uploads `bytes` for `user` and answers the parsed, contract-checked body. */
export async function saved(
	user: SessionUser,
	bytes: Uint8Array
): Promise<PageBackgroundSaved> {
	const res = await upload(user, bytes);
	if (res.status !== 200) {
		throw new Error(`expected 200, got ${res.status}: ${await res.text()}`);
	}
	return pageBackgroundSavedSchema.parse(await res.json());
}

/** The bytes GET answers for `user`, or null on 204. */
export async function stored(user: SessionUser): Promise<Uint8Array | null> {
	const res = await call("GET", user);
	if (res.status === 204) {
		return null;
	}
	expect(res.status).toBe(200);
	return new Uint8Array(await res.arrayBuffer());
}

interface ErrorBody {
	error: { code: string; message: string; requestId?: string };
}

/** Asserts an error answer's status and code; answers its message. */
export async function expectError(
	res: Response,
	status: number,
	code: string
): Promise<string> {
	const { error } = (await res.json()) as ErrorBody;
	expect([res.status, error.code]).toEqual([status, code]);
	return error.message;
}

/**
 * Uses up `user`'s whole window of one of the route's limits, so the next
 * request of that bucket answers 429 RATE_LIMITED.
 */
export async function exhaustLimit(
	name: keyof typeof PAGE_BACKGROUND_RATE_LIMITS,
	user: SessionUser
): Promise<void> {
	const { key, max, store, windowMs } = PAGE_BACKGROUND_RATE_LIMITS[name];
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

/** Marks the user banned, as staff do. */
export async function ban(user: SessionUser): Promise<void> {
	await db.UserModel.updateOne({ _id: user.id }, { $set: { banned: true } });
}

/** Database hooks every page background suite registers once. */
export function registerPageBackgroundSuite(): void {
	beforeAll(async () => {
		await resetTestDatabase();
	}, 60_000);

	afterAll(async () => {
		await clearTestDatabase();
		await db.mongoose.disconnect();
	}, 60_000);
}
