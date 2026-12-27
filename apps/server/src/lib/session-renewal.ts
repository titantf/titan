// A visit extends the sign-in of a normal session: its expiry in the database
// and the browser's cookie move together. The cookie has its own 7 days, so
// when only the database moved, a daily visitor was signed out a week after
// signing in.
import { PAGE_RENDER_HEADER } from "@hype/contracts/client";
import { log } from "evlog";
import type { Context } from "hono";

import { auth } from "../services";

const PUBLIC_RE = /\bpublic\b/;

/** Better Auth would refresh this session now (`expiresAt - expiresIn + updateAge <= now`). */
async function refreshDue(expiresAt: Date | string): Promise<boolean> {
	const { sessionConfig } = await auth.$context;
	return (
		new Date(expiresAt).getTime() -
			sessionConfig.expiresIn * 1000 +
			sessionConfig.updateAge * 1000 <=
		Date.now()
	);
}

/**
 * Whether a new cookie on this answer reaches the caller's cookie store. A
 * renewal happens once per `updateAge`, so a request that would lose the
 * cookie must leave it to the next one:
 * - the website's server reads for a page and drops the cookies of the answer;
 * - the phone app keeps only the cookies of its own `/api/auth/*` calls,
 *   where Better Auth renews the session itself;
 * - an answer that shared caches may store must never carry a session cookie.
 */
export const canTakeCookie = (request: Headers, answer: Headers): boolean =>
	!(
		request.has(PAGE_RENDER_HEADER) ||
		request.has("expo-origin") ||
		PUBLIC_RE.test(answer.get("Cache-Control") ?? "")
	);

/**
 * Renew the session of this request when it is due and send the new cookie.
 * Runs after the handler, never for a scoped (in-game) session. A failure is
 * logged and leaves the answer as it is: the next request tries again.
 */
export async function renewSession(
	c: Context,
	expiresAt: Date | string
): Promise<void> {
	const { headers } = c.req.raw;
	if (
		!(canTakeCookie(headers, c.res.headers) && (await refreshDue(expiresAt)))
	) {
		return;
	}
	try {
		const renewed = await auth.api.getSession({ headers, returnHeaders: true });
		// Null: this request signed the session out, or it was revoked meanwhile.
		if (renewed.response) {
			for (const cookie of renewed.headers.getSetCookie()) {
				c.header("Set-Cookie", cookie, { append: true });
			}
		}
	} catch (error) {
		log.warn({
			action: "session.renewal_failed",
			error: error instanceof Error ? error.message : String(error),
		});
	}
}
