// Which requests load a web session at all, and whether a scoped (in-game MOTD)
// session may make them (lib/in-game). lib/http.ts re-exports this file.
import { findPublicRead, PUBLIC_READS } from "@hype/contracts/public-reads";

import { inGameDecision } from "./in-game/decision";

const GAME_V1 = "/api/game/v1/";
const GAME_V1_STAFF = `${GAME_V1}admin/`;
const GAME_V1_PUBLIC = `${GAME_V1}public/`;

/**
 * Game API v1 server-to-server routes: everything under `/api/game/v1/`
 * except the staff pages (`/admin/*`, cookie + role) and the MOTD browser
 * landing (`/public/*`). They authenticate with the game server's Bearer
 * token only (`routes/game/auth.ts`), never with cookies, so they skip the
 * web session, user CSRF, `idempotent()` and the generic ETag middleware
 * (snapshot ETags are part of the game contract).
 */
export const isGameServerRoute = (path: string): boolean =>
	path.startsWith(GAME_V1) &&
	!path.startsWith(GAME_V1_STAFF) &&
	!path.startsWith(GAME_V1_PUBLIC);

/**
 * Viewer-independent reads that signed-in tabs poll but that are not in the
 * web's `PUBLIC_READS` registry (their responses are `no-store`): the server
 * browser payload (every 5 s) and the home activity feed (every 15 s).
 */
const SESSION_FREE_EXTRA: readonly string[] = [
	"/api/servers",
	"/api/core/activities",
];

/**
 * Route patterns whose GET answers the same for every caller, so the session
 * middleware does not load a session for them: `PUBLIC_READS`
 * (`@hype/contracts/public-reads`) plus `SESSION_FREE_EXTRA`. A handler on
 * this list sees `user`, `session` and `profile` as null even when the
 * request carries a valid cookie, so it must never read them (also not
 * through `requireUser`, `requireRole` or a per-user `rateLimit`):
 * `lib/session-free-reads.test.ts` walks the list and fails when one does.
 */
export const SESSION_FREE_READS: readonly string[] = [
	...PUBLIC_READS.map((entry) => entry.path),
	...SESSION_FREE_EXTRA,
];

/** True for a GET (or HEAD, which Hono routes as GET) of a `SESSION_FREE_READS` path. */
export const isSessionFreeRead = (method: string, path: string): boolean =>
	(method === "GET" || method === "HEAD") &&
	(SESSION_FREE_EXTRA.includes(path) || findPublicRead(path) !== undefined);

/**
 * Only the game API's staff pages use the web session. Loading one for the
 * server routes is wasted work, and the MOTD landing reads (and replaces) the
 * scoped cookie itself: a scoped MOTD cookie must not block the next MOTD
 * exchange (403 SCOPE). Viewer-independent public reads skip it too: two to
 * three MongoDB round trips per poll for an answer that ignores the viewer.
 */
export const skipsWebSession = (method: string, path: string): boolean =>
	path.startsWith("/api/auth/") ||
	isGameServerRoute(path) ||
	path.startsWith(GAME_V1_PUBLIC) ||
	isSessionFreeRead(method, path);

/**
 * True when a scoped (`game-motd`, signed in from the game) session may call
 * `method path`: lib/in-game/decision.ts, everything else answers 403 `SCOPE`.
 * The session-free public reads never load the session, so they answer a
 * scoped cookie exactly like a signed-out request.
 */
export function scopeAllows(method: string, path: string): boolean {
	const m = method === "HEAD" ? "GET" : method;
	return isSessionFreeRead(m, path) || inGameDecision(m, path) === "allow";
}

/**
 * Better Auth endpoints a scoped session may call: who is signed in, signing
 * out, and the normal Steam sign-in ("Continue with Steam", #1561). Steam
 * proves the account again and the player gets a new full session in place of
 * this one; nothing is linked or changed on the account that was signed in.
 */
const SCOPE_AUTH_ALLOW: ReadonlySet<string> = new Set([
	"/api/auth/get-session",
	"/api/auth/sign-in/steam",
	"/api/auth/sign-out",
	"/api/auth/steam/callback",
	"/api/auth/steam/sign-in",
]);

export const scopeAllowsAuth = (path: string): boolean =>
	SCOPE_AUTH_ALLOW.has(path);
