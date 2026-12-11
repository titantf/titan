// Shared harness of the Outpost HTTP suites (*.routes.test.ts): the real app
// with the board switched on, running on a test board (fixture catalog, fake
// backpacks, a movable clock), signed-in users with a role, and a request
// helper that sends Origin and Idempotency-Key like the web client.
// Test-only; never imported by the app.
import { afterAll, beforeAll, beforeEach, expect } from "bun:test";
import { randomUUID } from "node:crypto";

import type { Classified } from "@hype/contracts/tf2-trading/classified";
import type { TradeComment } from "@hype/contracts/tf2-trading/comments";
import type { OwnedItem } from "@hype/contracts/tf2-trading/items";
import type { Listing } from "@hype/contracts/tf2-trading/listing";
import type { Report } from "@hype/contracts/tf2-trading/moderation";
import { TF2_TRADING_API_PATH } from "@hype/contracts/tf2-trading/status";
import type { ZodType } from "zod";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { setTestEnv } from "../../../testing/test-env";

setTestEnv({
	DATABASE_URL: SERVER_TEST_DB_URL,
	JOBS_ENABLED: "false",
	// The board is held off by default (lib/feature-gate.ts); these suites test it on.
	TF2_TRADING_API_ENABLED: "true",
});

export const db = await import("@hype/db");
const { createApp } = await import("../../../app");
const { auth } = await import("../../../services");
const { ENV } = await import("../../../env.server");
const { sessionUserFactory } = await import("../../../testing/session-users");
const { setTradingDeps } = await import(
	"../../../services/tf2/trading/live-deps"
);
const { createTestBoard } = await import(
	"../../../services/tf2/trading/testing/board"
);

// What the suites use from the server, loaded here after the environment is
// set: a suite imports server modules only through this kit, never directly,
// or they would read the environment before the board is switched on.
export const {
	key: keyItem,
	offerLink,
	ownedItem,
	scattergun,
	unusualCaptain,
} = await import("../../../services/tf2/trading/testing/board");
export const { DEFINDEX, EFFECT } = await import(
	"../../../services/tf2/trading/testing/fixture-catalog"
);
export const { TRADING_LIMITS } = await import("../shared");
export const { memoryRateLimits } = await import("../../../lib/http");

export type { SessionUser } from "../../../testing/session-users";

type SessionUser = import("../../../testing/session-users").SessionUser;
type RateLimitOptions = import("../../../lib/http").RateLimitOptions;

export const app = createApp();
export const board = createTestBoard();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

const newUser = sessionUserFactory(
	{ auth, secret: ENV.BETTER_AUTH_SECRET },
	// This suite's own block of Steam ids.
	{ steamIdBase: 76_561_198_520_000_000n }
);

/** A signed-in trader with a linked Steam account ("user", "mod", "admin"). */
export const makeUser = (role = "user"): Promise<SessionUser> => newUser(role);

/** A signed-in user whose profile has no Steam account. */
export async function makeUserWithoutSteam(): Promise<SessionUser> {
	const user = await newUser("user");
	await db.ProfileModel.updateOne(
		{ userId: user.id },
		{ $unset: { steamId: 1 } }
	);
	return user;
}

export interface CallOptions {
	body?: unknown;
	/** The client address, as the edge proxy would append it. */
	ip?: string;
	/** null sends no Idempotency-Key; a string sends that one. */
	key?: string | null;
}

/** The address of a request that names none. */
export const DEFAULT_IP = "203.0.113.40";

/** A request to the app as the web client sends it; `url` is the full path. */
export async function request(
	method: string,
	url: string,
	user: SessionUser | null = null,
	{ body, ip = DEFAULT_IP, key }: CallOptions = {}
): Promise<Response> {
	const headers: Record<string, string> = {
		origin: ORIGIN,
		"x-forwarded-for": ip,
	};
	if (user) {
		headers.cookie = user.cookie;
	}
	const idem = key === undefined && method !== "GET" ? randomUUID() : key;
	if (idem) {
		headers["idempotency-key"] = idem;
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	return await app.request(url, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
}

/** A request to the board; `path` is below /api/tf2/trading. */
export const call = (
	method: string,
	path: string,
	user: SessionUser | null = null,
	options: CallOptions = {}
): Promise<Response> =>
	request(method, `${TF2_TRADING_API_PATH}${path}`, user, options);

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

/** Asserts an error answer: its status and code. */
export async function expectError(
	res: Response,
	status: number,
	code: string
): Promise<ErrorBody["error"]> {
	const error = await errorOf(res);
	expect([res.status, error.code]).toEqual([status, code]);
	return error;
}

type TradingLimit = keyof typeof TRADING_LIMITS;

/** Who a limit counts: a signed-in user, or a signed-out address. */
export type LimitSubject = SessionUser | { ip: string };

/** The bucket of `subject` in one of the board's limits. */
function bucketOf(limit: TradingLimit, subject: LimitSubject): string {
	const who = "ip" in subject ? `ip:${subject.ip}` : `u:${subject.id}`;
	return `${TRADING_LIMITS[limit].key}:${who}`;
}

/**
 * Uses up the whole window of `subject` in one of the board's limits, so the
 * next request of that bucket answers 429 RATE_LIMITED.
 */
export async function exhaustLimit(
	limit: TradingLimit,
	subject: LimitSubject
): Promise<void> {
	const options: RateLimitOptions = TRADING_LIMITS[limit];
	const bucket = bucketOf(limit, subject);
	if (options.store === "memory") {
		// Counted in this process: take every hit of the window.
		for (let hit = 0; hit < options.max; hit += 1) {
			memoryRateLimits.hit(bucket, options.windowMs);
		}
		return;
	}
	await db.RateLimitModel.updateOne(
		{ key: bucket },
		{
			$set: {
				count: options.max,
				resetAt: new Date(Date.now() + options.windowMs),
			},
		},
		{ upsert: true }
	);
}

/**
 * Starts `user`'s window of a per-account limit kept in MongoDB over, for a
 * test that sends more requests of one bucket than a window allows.
 */
export async function resetLimit(
	limit: TradingLimit,
	user: SessionUser
): Promise<void> {
	await db.RateLimitModel.deleteOne({ key: bucketOf(limit, user) });
}

let addressSeq = 0;
/** A client address no other test uses. */
export const nextIp = (): string => {
	addressSeq += 1;
	return `198.51.${100 + Math.floor(addressSeq / 250)}.${(addressSeq % 250) + 1}`;
};

/** One read as `user` (null: signed out) from the client address `ip`. */
export type Read = (user: SessionUser | null, ip: string) => Promise<Response>;

/**
 * Asserts that a read is limited per account and, signed out, per address:
 * once `limit` is used up the caller gets 429 RATE_LIMITED with Retry-After,
 * while another account and another address still get `status`.
 */
export async function expectLimitedPerCaller(
	limit: TradingLimit,
	read: Read,
	status = 200
): Promise<void> {
	const reader = await makeUser();
	const other = await makeUser();
	const ip = nextIp();
	await exhaustLimit(limit, reader);
	const limited = await read(reader, ip);
	expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
	await expectError(limited, 429, "RATE_LIMITED");
	// The account's count, not the address's: another account there still reads.
	expect((await read(other, ip)).status).toBe(status);

	const guestIp = nextIp();
	await exhaustLimit(limit, { ip: guestIp });
	await expectError(await read(null, guestIp), 429, "RATE_LIMITED");
	// Signed out the address counts: another address still reads, and so does
	// a signed-in account at the spent address.
	expect((await read(null, nextIp())).status).toBe(status);
	expect((await read(other, guestIp)).status).toBe(status);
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

let assetSeq = 1000;
/** A fresh asset id no other test uses. */
export const nextAssetId = (): string => {
	assetSeq += 1;
	return String(assetSeq);
};

/** The body of a listing: these haves for a key, with the owner's own link. */
export const listingInput = (
	owner: SessionUser,
	haves: readonly string[],
	extra: Record<string, unknown> = {}
) => ({
	haves,
	tradeOfferUrl: offerLink(owner.steamId),
	wants: [{ kind: "currency", price: { keys: 1, scrap: 0 } }],
	...extra,
});

/** Posts a listing of one fresh Scattergun put into the owner's backpack. */
export async function postListing(
	owner: SessionUser,
	extra: Record<string, unknown> = {}
): Promise<Listing> {
	const assetId = nextAssetId();
	board.setBackpack(owner.steamId, [scattergun(assetId)]);
	const res = await call("POST", "/listings", owner, {
		body: listingInput(owner, [assetId], extra),
	});
	return ok<Listing>(res, 201);
}

/** Posts a buy order for a Team Captain at `keys` keys. */
export async function postBuyOrder(
	owner: SessionUser,
	keys = 10,
	extra: Record<string, unknown> = {}
): Promise<Classified> {
	const res = await call("POST", "/classifieds", owner, {
		body: {
			intent: "buy",
			price: { keys, scrap: 0 },
			spec: { defindex: DEFINDEX.teamCaptain },
			...extra,
		},
	});
	return (await ok<{ order: Classified }>(res, 201)).order;
}

/**
 * Posts a sell order for `item` (by default a fresh unusual Team Captain),
 * put into the owner's backpack first, at `keys` keys.
 */
export async function postSellOrder(
	owner: SessionUser,
	keys = 10,
	extra: Record<string, unknown> = {},
	item: OwnedItem = unusualCaptain(nextAssetId())
): Promise<Classified> {
	board.setBackpack(owner.steamId, [item]);
	const res = await call("POST", "/classifieds", owner, {
		body: {
			assetId: item.assetId,
			intent: "sell",
			price: { keys, scrap: 0 },
			...extra,
		},
	});
	return (await ok<{ order: Classified }>(res, 201)).order;
}

/**
 * Asserts that `body` has exactly the fields of `schema`: parsing drops an
 * unknown field and fails on a missing one, so the parse must equal the body.
 */
export function expectShape<T>(schema: ZodType<T>, body: unknown): T {
	const parsed = schema.parse(body);
	expect(parsed).toEqual(body as T);
	return parsed;
}

/** The API path of a post: /listings/:id or /classifieds/:id. */
export const postPath = (post: { id: string }, kind = "listings"): string =>
	`/${kind}/${post.id}`;

/** Comments `body` under a post as `user`. */
export async function postComment(
	user: SessionUser,
	post: { id: string },
	body = "Would you take 2 keys for it?",
	kind = "listings"
): Promise<TradeComment> {
	const res = await call("POST", `${postPath(post, kind)}/comments`, user, {
		body: { body },
	});
	return ok<TradeComment>(res, 201);
}

/** Files a spam report on a post (or with `comment`, a comment) as `user`. */
export async function fileReport(
	user: SessionUser,
	path: string
): Promise<Report> {
	const res = await call("POST", `${path}/report`, user, {
		body: { details: "Posted the same trade ten times", reason: "spam" },
	});
	return ok<Report>(res, 201);
}

/** A moderator hides (or restores) a post or a comment. */
export async function setHidden(
	moderator: SessionUser,
	target: "posts" | "comments",
	id: string,
	hidden = true
): Promise<void> {
	const res = await call(
		"PUT",
		`/moderation/${target}/${id}/visibility`,
		moderator,
		{ body: hidden ? { hidden, reason: "Spam" } : { hidden } }
	);
	await ok(res);
}

/** Database and board hooks every Outpost suite registers once. */
export function registerOutpostSuite(): void {
	beforeAll(async () => {
		await resetTestDatabase();
		setTradingDeps(board.deps);
	}, 60_000);

	// The read limits count in this process: every test starts on fresh ones.
	beforeEach(() => {
		memoryRateLimits.clear();
	});

	afterAll(async () => {
		setTradingDeps(null);
		await clearTestDatabase();
		await db.mongoose.disconnect();
	}, 60_000);
}
