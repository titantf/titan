// The ban lockout (#835): an active ban keeps the account out of titan.tf,
// the API and Titan Desktop, not only out of the next sign-in.
// - `banGate` (app.ts, every /api/* request after the session loads): a
//   signed-in account with an active site ban (a ban for every server, from
//   the website, a game server or an import; or the Better Auth mirror) gets
//   403 BANNED from every route except the few the ban screen needs
//   (`BAN_OPEN_PATHS`). Staff keep working so they can moderate.
// - Better Auth routes (`/api/auth/*`, app.ts) allow only sign-out,
//   get-session and the Steam sign-in to a locked account (`banAllowsAuth`).
// - `/api/core/me` and `/viewer` carry the ban (`ban`), so the web and the
//   launcher show the ban screen in place of every page.
// Sessions are not ended (staff's are, services/admin/ban-sessions.ts):
// lifting or expiring the ban gives access back on the next request without
// signing in again. Answers are cached for 10
// seconds per SteamID (per API process), so a new ban or a lift takes hold
// within 10 seconds; an expiry inside that window is never cached.
import { hasRole } from "@hype/auth";
import { BANNED_CODE, type MeBan } from "@hype/contracts/core";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";

import { getActiveBan } from "../services/core/bans";
import { HttpError } from "./errors";
import type { AppEnv } from "./http";

/** What a locked account may still call: who it is, its ban, its strikes and its own appeal. */
export const BAN_OPEN_PATHS: readonly { method: string; path: string }[] = [
	{ method: "GET", path: "/api/core/me" },
	{ method: "GET", path: "/api/core/viewer" },
	{ method: "GET", path: "/api/core/bans/status" },
	{ method: "GET", path: "/api/core/bans/appeal" },
	{ method: "POST", path: "/api/core/bans/appeal" },
	{ method: "POST", path: "/api/core/bans/appeal/replies" },
	{ method: "GET", path: "/api/core/flags" },
	{ method: "GET", path: "/api/core/flags/switches" },
	{ method: "GET", path: "/api/me/strikes" },
	{ method: "POST", path: "/api/core/client-errors" },
];

export const isBanOpenPath = (method: string, path: string): boolean => {
	const m = method === "HEAD" ? "GET" : method;
	return BAN_OPEN_PATHS.some((open) => open.method === m && open.path === path);
};

/**
 * Better Auth endpoints a locked account may call. The launcher and the phone
 * app open the Steam sign-in as a page in the player's browser, where a 403
 * shows as raw text (#3649). Steam says who signs in, and the plugin refuses
 * a banned account itself and shows the ban, as in a signed-out browser.
 */
const BAN_AUTH_ALLOW: ReadonlySet<string> = new Set([
	"/api/auth/get-session",
	"/api/auth/sign-in/steam",
	"/api/auth/sign-out",
	"/api/auth/steam/callback",
	"/api/auth/steam/sign-in",
]);

export const banAllowsAuth = (path: string): boolean =>
	BAN_AUTH_ALLOW.has(path);

export const bannedError = () =>
	new HttpError(
		403,
		BANNED_CODE,
		"Your account is banned. You can see the ban and appeal it at titan.tf/banned."
	);

/** How long one answer is reused for the same SteamID (one read per window). */
const CACHE_MS = 10_000;
const CACHE_MAX = 5000;
const cache = new Map<string, { at: number; ban: MeBan | null }>();

/** Forget cached answers: one player's after a ban or lift, or all (tests). */
export function forgetBanLockouts(steamId?: string | null) {
	if (steamId) {
		cache.delete(steamId);
	} else {
		cache.clear();
	}
}

interface LockUser {
	id: string;
	role?: string | null;
	steamId?: unknown;
}

/**
 * The ban that locks this account out right now, or null: none for staff
 * (they moderate while banned elsewhere) and none without an active site ban.
 */
export async function banLockoutOf(
	user: LockUser | null | undefined,
	now = new Date()
): Promise<MeBan | null> {
	if (!user || hasRole(user.role ?? "user", "mod")) {
		return null;
	}
	const steamId = typeof user.steamId === "string" ? user.steamId : "";
	if (!steamId) {
		return null;
	}
	const hit = cache.get(steamId);
	if (hit && now.getTime() - hit.at < CACHE_MS) {
		return hit.ban;
	}
	const active = await getActiveBan(steamId, now);
	const ban: MeBan | null = active
		? {
				createdAt: active.createdAt.toISOString(),
				expiresAt: active.expiresAt?.toISOString() ?? null,
				id: active.legacyId === null ? active.id : String(active.legacyId),
				permanent: active.permanent || active.expiresAt === null,
				reason: active.reason,
			}
		: null;
	// An expiry inside the window ends the lockout on time.
	const endsSoon =
		ban?.expiresAt && Date.parse(ban.expiresAt) - now.getTime() < CACHE_MS;
	if (endsSoon) {
		cache.delete(steamId);
		return ban;
	}
	if (cache.size >= CACHE_MAX) {
		cache.clear();
	}
	cache.set(steamId, { at: now.getTime(), ban });
	return ban;
}

/**
 * The lockout of the signed-in user of this request (null when signed out).
 * Staff who still have to pass two-step sign-in count as staff: their session
 * only carries the player role until then.
 */
export const requestBanLockout = async (
	c: Context<AppEnv>
): Promise<MeBan | null> =>
	c.get("staffGate")
		? null
		: await banLockoutOf(c.get("user") as LockUser | null);

/** 403 BANNED for a locked account outside `BAN_OPEN_PATHS` (file header). */
export const banGate = createMiddleware<AppEnv>(async (c, next) => {
	if (
		c.get("user") &&
		!isBanOpenPath(c.req.method, c.req.path) &&
		(await requestBanLockout(c))
	) {
		throw bannedError();
	}
	await next();
});
