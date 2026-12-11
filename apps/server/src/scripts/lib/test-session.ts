// Dev/test-only session minting for seeded users (no Steam round-trip).
//
// Used by the demo seed (to drive the real API in-process as each seeded
// user) and by `bun run test:session` (Playwright storage states). Never
// reachable over HTTP: there is no route, only these scripts, and they refuse
// to run in production or without the explicit opt-in flag.
import { createHmac } from "node:crypto";

import type { Auth } from "@hype/auth";

export interface MintedSession {
	/** Session cookie name (`hype.session_token`, `__Secure-` prefixed on https). */
	cookieName: string;
	/** URL-encoded signed cookie value (`<token>.<hmac>`), as Better Auth sets it. */
	cookieValue: string;
	expiresAt: Date;
	/** `Cookie` request header value. */
	header: string;
	/** Raw session token (the `session.token` column) — for cleanup. */
	token: string;
}

export class TestSessionsDisabled extends Error {
	constructor(reason: string) {
		super(`Test sessions are disabled: ${reason}`);
		this.name = "TestSessionsDisabled";
	}
}

/**
 * Throws unless test sessions are allowed: never with NODE_ENV=production or
 * an https BETTER_AUTH_URL (a deployed origin), and only with the explicit
 * opt-in flag (`HYPE_TEST_SESSIONS=true`).
 */
export function assertTestSessionsAllowed(env: {
	BETTER_AUTH_URL: string;
	HYPE_TEST_SESSIONS?: boolean | undefined;
	NODE_ENV?: string | undefined;
}): void {
	if (env.NODE_ENV === "production") {
		throw new TestSessionsDisabled("NODE_ENV is production");
	}
	if (env.BETTER_AUTH_URL.startsWith("https://")) {
		throw new TestSessionsDisabled(
			"BETTER_AUTH_URL is https (deployed origin)"
		);
	}
	if (env.HYPE_TEST_SESSIONS !== true) {
		throw new TestSessionsDisabled("set HYPE_TEST_SESSIONS=true to opt in");
	}
}

/** Better Auth signed-cookie value: `<token>.<base64 HMAC-SHA256(secret, token)>`. */
export function signSessionToken(token: string, secret: string): string {
	const signature = createHmac("sha256", secret).update(token).digest("base64");
	return encodeURIComponent(`${token}.${signature}`);
}

/**
 * Create a real Better Auth session for `userId` through the internal adapter
 * (same row a Steam sign-in creates) and return its signed cookie. Callers
 * must check `assertTestSessionsAllowed` (or, for the seed, own the session's
 * lifetime and revoke it when done).
 */
export async function mintSession(
	auth: Auth,
	userId: string,
	secret: string
): Promise<MintedSession> {
	const ctx = await auth.$context;
	const session = await ctx.internalAdapter.createSession(userId);
	const cookieName = ctx.authCookies.sessionToken.name;
	const cookieValue = signSessionToken(session.token, secret);
	return {
		cookieName,
		cookieValue,
		expiresAt: new Date(session.expiresAt),
		header: `${cookieName}=${cookieValue}`,
		token: session.token,
	};
}
