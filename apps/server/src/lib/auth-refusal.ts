// What a signed-in session may not do under /api/auth (app.ts, before Better
// Auth answers): a ban locks the account out of linking and every other auth
// action but signing in or out (#835, lib/ban-gate.ts); an in-game MOTD
// session may not link or change anything.
import type { Context } from "hono";

import { banAllowsAuth, banLockoutOf, bannedError } from "./ban-gate";
import { type AppEnv, errorBody, MOTD_SCOPE, scopeAllowsAuth } from "./http";

/** The website's ban page: a signed-in player sees their own ban there. */
const BAN_PAGE = "/banned";

/**
 * Addresses the player's browser opens as a page, where a 403 shows as raw
 * text: Login with Titan, and the way back from Discord or GitHub.
 */
const isPage = (method: string, path: string): boolean =>
	method === "GET" &&
	(path === "/api/auth/oauth2/authorize" ||
		path.startsWith("/api/auth/callback/"));

/** The answer to a session that may not use this auth route, or null. */
export async function authRefusal(
	c: Context<AppEnv>,
	user: Parameters<typeof banLockoutOf>[0],
	scope: string | null | undefined
): Promise<Response | null> {
	const { method, path } = c.req;
	if (!banAllowsAuth(path) && (await banLockoutOf(user))) {
		if (isPage(method, path)) {
			c.header("Cache-Control", "no-store");
			return c.redirect(BAN_PAGE, 302);
		}
		const { code, message } = bannedError();
		return c.json(errorBody(code, message), 403);
	}
	if (scope === MOTD_SCOPE && !scopeAllowsAuth(path)) {
		return c.json(
			errorBody("SCOPE", "Sign in with Steam for full access"),
			403
		);
	}
	return null;
}
