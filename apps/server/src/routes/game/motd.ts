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
	usedMotdToken,
	webOrigin,
} from "../../services/game/core/motd";
import {
	type GameEnv,
	gameServer,
	motdLinkLimit,
	requireCapability,
} from "./auth";

/** Bearer: POST /players/:steamId64/motd-token { redirect? } → one-time link. */
export const motdTokenRoutes = new Hono<GameEnv>().post(
	"/players/:steamId64/motd-token",
	describe({ summary: "One-time MOTD sign-in link for a present player" }),
	motdLinkLimit,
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

/** How long a repeated landing waits, so the first one's cookies are set by then. */
const REPEAT_WAIT_MS = 500;

type MotdLink = NonNullable<Awaited<ReturnType<typeof claimMotdToken>>>;

/** Why a link may not be used any more (null: it may), checked at every landing. */
async function checkLink(
	link: MotdLink
): Promise<Awaited<ReturnType<typeof checkMotdAccount>>> {
	// The server's key may have been revoked, or the server suspended,
	// disabled or re-tiered, since it made the token.
	if (!(await motdServerAllowed(link))) {
		return { refusal: "server", staff: false };
	}
	// The account may have changed since the token was made.
	return await checkMotdAccount(link.userId, link.steamId);
}

/** The scoped session of a claimed link, or null when the account just moved. */
async function openMotdSession(
	claimed: MotdLink,
	userAgent: string
): Promise<string | null> {
	const { internalAdapter } = await auth.$context;
	const session = await internalAdapter.createSession(
		String(claimed.userId),
		true,
		{
			expiresAt: new Date(Date.now() + MOTD_SESSION_SECONDS * 1000),
			scope: MOTD_SCOPE,
			// Better Auth reads this from its own requests only, and this is not one.
			userAgent,
		},
		true
	);
	if (!session) {
		throw new HttpError(500, "SESSION_FAILED", "Could not sign in");
	}
	// Read again now that the session exists: the account may have moved to
	// another Steam account since the check of the link (#246), which ends only
	// the sessions it sees. The cookie has not left yet.
	const { refusal } = await checkMotdAccount(claimed.userId, claimed.steamId);
	if (refusal) {
		await internalAdapter.deleteSession(session.token);
		logMotdRefusal(refusal, {
			serverId: claimed.serverId,
			steamId: claimed.steamId,
		});
		return null;
	}
	return session.token;
}

/** The session this browser already holds, or null. */
async function heldSession(headers: Headers) {
	if (!headers.get("cookie")) {
		return null;
	}
	const held = await auth.api
		.getSession({ headers, query: { disableRefresh: true } })
		.catch(() => null);
	if (!held) {
		return null;
	}
	const { scope } = held.session as { scope?: string | null };
	return {
		inGame: scope === MOTD_SCOPE,
		token: held.session.token,
		userId: held.user.id,
	};
}

/**
 * Where an old link goes (#1989). TF2's browser loads the last page again long
 * after its link ran out: a player who is still signed in gets a page, not the
 * sign-in error. It gives no cookie and no session.
 */
async function oldLinkPage(headers: Headers): Promise<string> {
	const held = await heldSession(headers);
	if (!held) {
		return "/login?error=motd_expired";
	}
	return held.inGame ? "/welcome?ingame=1" : "/";
}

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
		const token = c.req.param("token");
		const claimed = await claimMotdToken(token);
		const link = claimed ?? (await usedMotdToken(token));
		if (!link) {
			logMotdRefusal("unknown_or_used");
			return c.redirect(`${base}${await oldLinkPage(c.req.raw.headers)}`, 302);
		}
		const { refusal, staff } = await checkLink(link);
		if (refusal) {
			logMotdRefusal(refusal, {
				serverId: link.serverId,
				steamId: link.steamId,
			});
			return c.redirect(expired, 302);
		}
		// TF2's browser often loads a link twice. The first landing signed in;
		// the repeat goes to the same page and gets no cookie and no session.
		if (!claimed) {
			logMotdRefusal("unknown_or_used", {
				serverId: link.serverId,
				steamId: link.steamId,
			});
			await new Promise((resolve) => setTimeout(resolve, REPEAT_WAIT_MS));
			return c.redirect(`${base}${link.redirect || "/"}`, 302);
		}
		const ctx = await auth.$context;
		// Replace (never stack) the scoped session the in-game browser holds.
		const previous = await heldSession(c.req.raw.headers);
		if (previous?.inGame) {
			await ctx.internalAdapter.deleteSession(previous.token);
		} else if (previous) {
			// A full web session is never replaced (login CSRF: a player could
			// send their own link to someone else and sign them out). The token
			// is burnt; a different user only lands on the home page.
			const sameUser = previous.userId === String(claimed.userId);
			return c.redirect(
				`${base}${sameUser ? claimed.redirect || "/" : "/"}`,
				302
			);
		}
		const sessionToken = await openMotdSession(
			claimed,
			(c.req.header("user-agent") ?? "").slice(0, 512)
		);
		if (!sessionToken) {
			return c.redirect(expired, 302);
		}
		logMotdSignIn({
			serverId: claimed.serverId,
			staff,
			steamId: claimed.steamId,
		});
		const cookie = ctx.authCookies.sessionToken;
		const attrs = cookie.attributes;
		setCookie(c, cookie.name, signCookieValue(sessionToken, ctx.secret), {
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
