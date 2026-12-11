// Shared harness of the /api/tf2/steam HTTP suites (*.routes.test.ts): the
// real app with the Steam reads switched on, reading the fixture TF2 item
// data from a temp folder and Steam through a fake Web API (no network),
// signed-in users from this suite's own block of Steam ids, and a request
// helper that can send a client address. Test-only; never imported by the app.
import { afterAll, beforeAll, beforeEach } from "bun:test";

import { TF2_STEAM_API_PATH } from "@hype/contracts/tf2-steam";

import { writeFixtureCatalog } from "../../../services/tf2/steam/testing/catalog";
import type { FakeReaderOptions } from "../../../services/tf2/steam/testing/fake-steam";
import {
	createFakeSteam,
	fakeSteamReader,
} from "../../../services/tf2/steam/testing/fake-steam";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { setTestEnv } from "../../../testing/test-env";

setTestEnv({
	DATABASE_URL: SERVER_TEST_DB_URL,
	JOBS_ENABLED: "false",
	// The reads are held off by default (lib/feature-gate.ts); these suites test them on.
	TF2_CATALOG_DIR: writeFixtureCatalog(),
	TF2_STEAM_API_ENABLED: "true",
});

export const db = await import("@hype/db");
const { createApp } = await import("../../../app");
const { auth } = await import("../../../services");
const { ENV } = await import("../../../env.server");
const { sessionUserFactory } = await import("../../../testing/session-users");
const { setDefaultSteamReader } = await import(
	"../../../services/tf2/steam/default-reader"
);
// The route limits, loaded after setTestEnv: ../limits reaches ENV through
// lib/http, so a suite importing it directly would read ENV with the flag off.
export const {
	ACCOUNT_READS,
	GUEST_READS,
	OWN_REFRESHES,
	STATUS_READS_PER_MINUTE,
} = await import("../limits");

export type { SessionUser } from "../../../testing/session-users";

type SessionUser = import("../../../testing/session-users").SessionUser;

export const app = createApp();
/** The fake Steam every suite reads through. */
export const steam = createFakeSteam();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

const newUser = sessionUserFactory(
	{ auth, secret: ENV.BETTER_AUTH_SECRET },
	// This suite's own block of Steam ids.
	{ steamIdBase: 76_561_198_530_000_000n }
);

/** A signed-in user with a linked Steam account. */
export const makeUser = (
	profile: Record<string, unknown> = {}
): Promise<SessionUser> => newUser("user", { profile });

/** A signed-in user whose profile has no Steam account. */
export async function makeUserWithoutSteam(): Promise<SessionUser> {
	const user = await newUser("user");
	await db.ProfileModel.updateOne(
		{ userId: user.id },
		{ $unset: { steamId: 1 } }
	);
	return user;
}

/** A Steam id no user of this suite has. */
export const STRANGER = "76561198539999001";

/** Reads go through a fresh reader on the fake Steam: an empty cache and budget. */
export function useSteam(options: FakeReaderOptions = {}): void {
	setDefaultSteamReader(fakeSteamReader(steam, options));
}

export interface CallOptions {
	/** The client address, as the edge proxy would append it. */
	ip?: string;
	user?: SessionUser | null;
}

/** A GET below /api/tf2/steam. */
export async function get(
	path: string,
	{ ip = "203.0.113.10", user = null }: CallOptions = {}
): Promise<Response> {
	const headers: Record<string, string> = {
		origin: ORIGIN,
		"x-forwarded-for": ip,
	};
	if (user) {
		headers.cookie = user.cookie;
	}
	return await app.request(`${TF2_STEAM_API_PATH}${path}`, { headers });
}

export interface ErrorBody {
	error: {
		code: string;
		details?: {
			issues?: { message: string; path: string }[];
			retryAt?: string;
		};
		message: string;
	};
}

export const errorOf = async (res: Response): Promise<ErrorBody["error"]> =>
	((await res.json()) as ErrorBody).error;

/** The parsed body of an answer that must have `status`. */
export async function ok<T>(res: Response, status = 200): Promise<T> {
	if (res.status !== status) {
		throw new Error(
			`expected ${status}, got ${res.status}: ${await res.text()}`
		);
	}
	return (await res.json()) as T;
}

/** The rate limit counters of these routes (./limits.ts), cleared before each test. */
const STEAM_RATE_LIMIT_KEYS = /^tf2\.steam\./u;

/** Database and Steam hooks every suite registers once. */
export function registerSteamSuite(): void {
	beforeAll(async () => {
		await resetTestDatabase();
	}, 60_000);

	beforeEach(async () => {
		steam.reset();
		useSteam();
		await db.RateLimitModel.deleteMany({ key: STEAM_RATE_LIMIT_KEYS });
	});

	afterAll(async () => {
		setDefaultSteamReader(null);
		await clearTestDatabase();
		await db.mongoose.disconnect();
	}, 60_000);
}

export { expect } from "bun:test";
