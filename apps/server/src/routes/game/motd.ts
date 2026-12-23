// MOTD single sign-on (ARCHITECTURE.md §9.5). The token rules live in
// services/game/core/motd.ts; the exchange mints a SCOPED Better Auth session
// (`game-motd`, 2 h, only the routes lib/in-game allows) (#481, #1561).
import { rateLimitSubjectIp } from "@hype/contracts/client-ip";
import { INGAME_COOKIE } from "@hype/contracts/ingame";
import { SteamId64 } from "@hype/game-contract";
import { Hono } from "hono";
import { setCookie } from "hono/cookie";
import { z } from "zod";

import { type AppEnv, HttpError, MOTD_SCOPE, validate } from "../../lib/http";
import { getClientIp, memoryRateLimits } from "../../lib/rate-limit";
import { describe } from "../../lib/route-meta";
import { auth } from "../../services";
import {
	checkMotdAccount,
	claimMotdToken,
	logMotdRefusal,
	logMotdSignIn,
	MOTD_SESSION_SECONDS,
	mintMotdLink,
	motdServerAllowed,
	serverKeyHashOf,
	signCookieValue,
	webOrigin,
} from "../../services/game/core/motd";
import {
	defaultLimit,
	type GameEnv,
	gameServer,
	requireCapability,
} from "./auth";

/** Bearer: POST /players/:steamId64/motd-token { redirect? } → one-time link. */
export const motdTokenRoutes = new Hono<GameEnv>().post(
	"/players/:steamId64/motd-token",
	describe({ summary: "One-time MOTD sign-in link for a present player" }),
	defaultLimit,
	requireCapability("sso"),
	validate("param", z.object({ steamId64: SteamId64 })),
	validate("json", z.object({ redirect: z.string().max(256).optional() })),
	async (c) =>
		c.json(
			await mintMotdLink(
				gameServer(c),
				c.req.valid("param").steamId64,
				c.req.valid("json").redirect,
				serverKeyHashOf(c.req.header("authorization"))
			)
		)
);

/** Landing tries per client IP per minute (per process). */
export const MOTD_EXCHANGE_PER_MINUTE = 30;

export const motdExchangeBucket = (ip: string) =>
	`motd.exchange:${rateLimitSubjectIp(ip)}`;

/** Public: GET /public/motd/:token → scoped session cookie → redirect. */
export const motdPublicRoutes = new Hono<AppEnv>().get(
	"/motd/:token",
	describe({
		status: 302,
		summary:
			"MOTD landing: exchange a one-time token for a scoped web session, then redirect",
	}),
	async (c) => {
		const base = webOrigin();
		const expired = `${base}/login?error=motd_expired`;
		// The URL is a credential: never cached, never sent on as a referrer.
		c.header("Cache-Control", "no-store");
		c.header("Referrer-Policy", "no-referrer");
		const tries = memoryRateLimits.hit(
			motdExchangeBucket(getClientIp(c)),
			60_000
		);
		if (tries.count > MOTD_EXCHANGE_PER_MINUTE) {
			logMotdRefusal("ip_limited");
			return c.redirect(expired, 302);
		}
		const claimed = await claimMotdToken(c.req.param("token"));
		if (!claimed) {
			logMotdRefusal("unknown_or_used");
			return c.redirect(expired, 302);
		}
		// The server's key may have been revoked, or the server suspended,
		// disabled or re-tiered, since it made the token.
		if (!(await motdServerAllowed(claimed))) {
			logMotdRefusal("server", {
				serverId: claimed.serverId,
				steamId: claimed.steamId,
			});
			return c.redirect(expired, 302);
		}
		// The account may have changed since the token was made.
		const { refusal, staff } = await checkMotdAccount(
			claimed.userId,
			claimed.steamId
		);
		if (refusal) {
			logMotdRefusal(refusal, {
				serverId: claimed.serverId,
				steamId: claimed.steamId,
			});
			return c.redirect(expired, 302);
		}
		const ctx = await auth.$context;
		// Replace (never stack) the scoped session the in-game browser holds.
		if (c.req.header("cookie")) {
			const previous = await auth.api
				.getSession({
					headers: c.req.raw.headers,
					query: { disableRefresh: true },
				})
				.catch(() => null);
			const scope = (previous?.session as { scope?: string | null } | undefined)
				?.scope;
			if (previous && scope === MOTD_SCOPE) {
				await ctx.internalAdapter.deleteSession(previous.session.token);
			} else if (previous) {
				// A full web session is never replaced (login CSRF: a player could
				// send their own link to someone else and sign them out). The token
				// is burnt; a different user only lands on the home page.
				const sameUser = previous.user.id === String(claimed.userId);
				return c.redirect(
					`${base}${sameUser ? claimed.redirect || "/" : "/"}`,
					302
				);
			}
		}
		const session = await ctx.internalAdapter.createSession(
			String(claimed.userId),
			true,
			{
				expiresAt: new Date(Date.now() + MOTD_SESSION_SECONDS * 1000),
				scope: MOTD_SCOPE,
			},
			true
		);
		if (!session) {
			throw new HttpError(500, "SESSION_FAILED", "Could not sign in");
		}
		logMotdSignIn({
			serverId: claimed.serverId,
			staff,
			steamId: claimed.steamId,
		});
		const cookie = ctx.authCookies.sessionToken;
		const attrs = cookie.attributes;
		setCookie(c, cookie.name, signCookieValue(session.token, ctx.secret), {
			httpOnly: true,
			maxAge: MOTD_SESSION_SECONDS,
			path: attrs.path ?? "/",
			sameSite: "Lax",
			secure: Boolean(attrs.secure),
		});
		// Better Auth skips its sliding refresh for "don't remember me" sessions:
		// the scoped session keeps its 2 h expiry (lib/http.ts also enforces it).
		const dontRemember = ctx.authCookies.dontRememberToken;
		setCookie(c, dontRemember.name, signCookieValue("true", ctx.secret), {
			httpOnly: true,
			maxAge: MOTD_SESSION_SECONDS,
			path: dontRemember.attributes.path ?? "/",
			sameSite: "Lax",
			secure: Boolean(dontRemember.attributes.secure),
		});
		// The browser that takes this link is the game's MOTD panel: the web app
		// gives it the panel look for as long as the session lasts.
		setCookie(c, INGAME_COOKIE, "1", {
			maxAge: MOTD_SESSION_SECONDS,
			path: "/",
			sameSite: "Lax",
			secure: Boolean(attrs.secure),
		});
		return c.redirect(`${base}${claimed.redirect || "/"}`, 302);
	}
);
