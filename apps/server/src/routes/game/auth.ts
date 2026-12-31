// Game API v1 middleware (ARCHITECTURE.md §9.1, §9.2): the existing per-server
// Bearer token (sha256 stored on GameServer, rotation grace window), the
// suspension check, HTTPS in production and per-class capabilities.
import { type EventClass, LIMITS } from "@hype/game-contract";
import { createMiddleware } from "hono/factory";

import { ENV } from "../../env.server";
import {
	type AppEnv,
	getClientIp,
	HttpError,
	rateLimit,
	unauthorized,
} from "../../lib/http";
import { tagRoute } from "../../lib/route-meta";
import { storedServerName } from "../../services/chat/server-names";
import { privateReadsAllowed } from "../../services/game/core/presence";
import { hasCapability, toServerCtx } from "../../services/game/core/trust";
import type { GameServerCtx } from "../../services/game/core/types";
import {
	activeServerTokenHashes,
	cachedServerFromToken,
	forgetServerTokens,
	freshServerFromToken,
	hashServerToken,
} from "../../services/servers/game";

export type GameEnv = AppEnv & {
	Variables: AppEnv["Variables"] & { gameServer: GameServerCtx };
};

/** Shape of a server token header (`Bearer gs_<base64url>`). */
const BEARER_RE = /^Bearer gs_[A-Za-z0-9_-]{20,200}$/;

/** Failed token lookups per client IP and minute (memory; never touches Mongo). */
const AUTH_FAILURES_PER_MINUTE = 30;
const authFailures = new Map<string, { count: number; resetAt: number }>();

/**
 * Snapshot of the currently valid token hashes, read at most every 10 s
 * whatever the request rate. A throttled IP still lets a token found in it
 * through to the real lookup, so bad tokens from a shared IP (a co-tenant,
 * or every caller behind a misconfigured proxy) cannot lock out the valid
 * servers on it, while unknown tokens stay throttled without a per-request
 * Mongo query.
 */
const VALID_HASHES_MAX_AGE_MS = 10_000;
let validHashes: { at: number; hashes: Promise<Set<string>> } | null = null;

function validTokenHashes(now = Date.now()): Promise<Set<string>> {
	if (!validHashes || now - validHashes.at > VALID_HASHES_MAX_AGE_MS) {
		const hashes = activeServerTokenHashes(new Date(now)).catch(
			() => new Set<string>()
		);
		validHashes = { at: now, hashes };
	}
	return validHashes.hashes;
}

function authFailureBlocked(ip: string, now = Date.now()): boolean {
	const entry = authFailures.get(ip);
	return Boolean(
		entry && entry.resetAt > now && entry.count >= AUTH_FAILURES_PER_MINUTE
	);
}

function countAuthFailure(ip: string, now = Date.now()): void {
	const entry = authFailures.get(ip);
	if (!entry || entry.resetAt <= now) {
		if (authFailures.size > 10_000) {
			authFailures.clear();
		}
		authFailures.set(ip, { count: 1, resetAt: now + 60_000 });
		return;
	}
	entry.count += 1;
}

/** Tests only: forget the throttle state, the valid-token snapshot and the token cache. */
export function resetGameAuthThrottle(): void {
	authFailures.clear();
	validHashes = null;
	forgetServerTokens();
}

/**
 * Whether read requests may resolve their token from the 5 s cache
 * (`cachedServerFromToken`). Off under NODE_ENV=test: the suites rewrite
 * `GameServer` rows straight in the database (the "another process" case)
 * and expect the very next request to see it. `auth-cache.test.ts` turns it
 * on and covers the cached path.
 */
let tokenCacheForTests: boolean | null = null;
/** Read per request: auth-surface.test.ts loads the app as "development". */
const tokenCacheOn = () => tokenCacheForTests ?? ENV.NODE_ENV !== "test";

/** Tests only: switch the token cache on or off (and empty it). */
export function setGameTokenCache(enabled: boolean): void {
	tokenCacheForTests = enabled;
	forgetServerTokens();
}

/**
 * Cheap pre-check before any body is buffered or Mongo is queried: Bearer
 * routes need a well-formed token header, and an IP with many failed
 * lookups is throttled (429) for the rest of its minute — except for tokens
 * in the valid-token snapshot, which still get the full lookup (one revoked
 * since the snapshot then fails it as usual).
 */
export const bearerPrecheck = createMiddleware<AppEnv>(async (c, next) => {
	const header = c.req.header("authorization") ?? "";
	if (!BEARER_RE.test(header)) {
		throw unauthorized("Server token required");
	}
	if (
		authFailureBlocked(getClientIp(c)) &&
		!(await validTokenHashes()).has(hashServerToken(header.slice(7)))
	) {
		throw new HttpError(429, "RATE_LIMITED", "Too many failed token checks");
	}
	await next();
});

const BAN_LOOKUP_PATH_RE = /^\/api\/game\/v1\/players\/[^/]+\/snapshot$/;

/**
 * Ban-only snapshot reads stay open while a server token is suspended so
 * banned players are still refused on join; every other route keeps 403
 * SUSPENDED.
 */
function isSuspendedBanLookup(c: {
	req: {
		method: string;
		path: string;
		queries: (key: string) => string[] | undefined;
	};
}): boolean {
	if (c.req.method !== "GET" && c.req.method !== "HEAD") {
		return false;
	}
	if (!BAN_LOOKUP_PATH_RE.test(c.req.path)) {
		return false;
	}
	const values = c.req.queries("sections");
	if (values?.length !== 1) {
		return false;
	}
	const raw = values[0] ?? "";
	if (raw.length > 512) {
		return false;
	}
	const list = [
		...new Set(
			raw
				.split(",")
				.map((x) => x.trim())
				.filter(Boolean)
		),
	];
	return list.length === 1 && list[0] === "bans";
}

/**
 * Resolve the calling server from `Authorization: Bearer gs_…` (403 SUSPENDED
 * when suspended, except ban-only snapshot lookups for servers allowed private
 * reads).
 */
export const requireGameServer = tagRoute(
	createMiddleware<GameEnv>(async (c, next) => {
		const header = c.req.header("authorization") ?? "";
		const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
		if (!token) {
			throw unauthorized("Server token required");
		}
		// Reads (snapshot, inventory, long-polls: the bulk of the traffic) may
		// use a token resolved up to 5 s ago. Everything that writes resolves it
		// against MongoDB, so a revoked, suspended or re-tiered server never
		// writes on a stale answer, whichever process made the change.
		const cacheable =
			tokenCacheOn() && (c.req.method === "GET" || c.req.method === "HEAD");
		const server = await (cacheable
			? cachedServerFromToken(token)
			: freshServerFromToken(token));
		if (!server) {
			countAuthFailure(getClientIp(c));
			throw unauthorized("Invalid server token");
		}
		const known = toServerCtx(server);
		// A server without an alias: every text says its live name, not its
		// address (#2873).
		const name = await storedServerName(known.address, known.name);
		const serverCtx = { ...known, name };
		if (
			serverCtx.suspended &&
			!(privateReadsAllowed(serverCtx) && isSuspendedBanLookup(c))
		) {
			throw new HttpError(403, "SUSPENDED", "Server token suspended");
		}
		c.set("gameServer", serverCtx);
		// Every game request's wide event names its server (and whether the
		// token is the current one or the previous one in its rotation grace).
		c.get("log")?.set({
			game: {
				serverId: String(server._id),
				...(serverCtx.suspended ? { suspended: true } : {}),
				tokenGeneration:
					server.apiKeyHash === hashServerToken(token) ? "current" : "previous",
				trust: server.trust,
			},
		});
		if (cacheable) {
			await next();
			return;
		}
		try {
			await next();
		} finally {
			// A server's own write can change its row (its standing
			// included), so its cached answer does not outlive the request.
			forgetServerTokens(server._id);
		}
	}),
	{ kind: "auth", role: "game-server", schemes: ["gameServer"] }
);

/** In production only HTTPS (directly or behind a proxy) unless GAME_API_ALLOW_HTTP. */
export const requireHttps = createMiddleware<AppEnv>(async (c, next) => {
	if (ENV.NODE_ENV === "production" && ENV.GAME_API_ALLOW_HTTP !== true) {
		const proto =
			c.req.header("x-forwarded-proto")?.split(",")[0]?.trim() ??
			new URL(c.req.url).protocol.replace(":", "");
		if (proto !== "https") {
			throw new HttpError(403, "HTTPS_REQUIRED", "HTTPS is required");
		}
	}
	await next();
});

/** 403 unless the server's capabilities include `cls` (§9.2). */
export const requireCapability = (cls: EventClass) =>
	createMiddleware<GameEnv>(async (c, next) => {
		if (!hasCapability(c.get("gameServer"), cls)) {
			throw new HttpError(
				403,
				"FORBIDDEN_CAPABILITY",
				`This server lacks the ${cls} capability`
			);
		}
		await next();
	});

export const gameServer = (c: { get: (key: "gameServer") => GameServerCtx }) =>
	c.get("gameServer");

/**
 * Per-server rate limit, counted in this process (no MongoDB write per game
 * request). It guards against a runaway plugin, so with several API
 * processes each one allowing `max` is fine. Value flows are bounded by the
 * budgets, which stay in MongoDB.
 */
export const perServerLimit = (key: string, max: number) =>
	rateLimit({
		by: (c) =>
			`gs:${String((c as unknown as { get: (k: "gameServer") => GameServerCtx }).get("gameServer")._id)}`,
		key,
		max,
		store: "memory",
		windowMs: 60_000,
	});

/** Routes without a tighter limit: `LIMITS.otherRequestsPerMinute` per server. */
export const defaultLimit = perServerLimit(
	"game.other",
	LIMITS.otherRequestsPerMinute
);

/**
 * The sign-in link of the in-game page, asked for every player who joins. Its
 * own count: when the other routes of a full server used up `game.other`, the
 * page opened signed out.
 */
export const motdLinkLimit = perServerLimit(
	"game.motd-link",
	LIMITS.otherRequestsPerMinute
);

/**
 * Open `GET /rcon` or `POST /players:revs` calls of one server: one in
 * steady state, a second while an old call still times out.
 */
export const LONG_POLLS_PER_SERVER = 2;

const openPolls = new Map<string, number>();

/**
 * At most `max` concurrent long-polls of one kind (`route`, which is chat,
 * rcon or revs) per server, 429 above it. A plugin keeps one call of each kind open;
 * a second one overlaps for a moment after a map change or a timeout.
 */
export const longPollSlots = (route: string, max: number) =>
	createMiddleware<GameEnv>(async (c, next) => {
		const key = `${route}:${String(c.get("gameServer")._id)}`;
		const open = openPolls.get(key) ?? 0;
		if (open >= max) {
			throw new HttpError(429, "RATE_LIMITED", "Too many open long-polls");
		}
		openPolls.set(key, open + 1);
		try {
			await next();
		} finally {
			const left = (openPolls.get(key) ?? 1) - 1;
			if (left <= 0) {
				openPolls.delete(key);
			} else {
				openPolls.set(key, left);
			}
		}
	});

/** Open long-polls of this process, all servers and kinds (tests). */
export const openLongPolls = (): number => {
	let open = 0;
	for (const count of openPolls.values()) {
		open += count;
	}
	return open;
};

const INVALID_JSON = Symbol("invalid-json");

/** Parsed JSON body or a 400 (the body limit already ran before this). */
export async function readJsonBody(c: {
	req: { json: () => Promise<unknown> };
}): Promise<unknown> {
	const body = await c.req.json().catch(() => INVALID_JSON);
	if (body === INVALID_JSON) {
		throw new HttpError(400, "INVALID_JSON", "Body must be JSON");
	}
	return body;
}
