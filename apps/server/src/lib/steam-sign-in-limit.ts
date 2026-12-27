/**
 * Too many Steam sign-ins from one address. "Sign in with Steam" is a plain
 * link, so Better Auth's 429 JSON would be the whole page the player sees:
 * the browser goes to /login instead, which says to wait. The limit itself is
 * Better Auth's (packages/auth `rateLimit`). It answers before any plugin, so
 * this wraps its answer. `POST /sign-in/steam` is called by code and keeps the
 * JSON.
 */
import { safeReturnPath } from "@hype/contracts/return-page";

/** The two addresses a browser opens as a page. */
const PAGE_PATHS = new Set([
	"/api/auth/steam/callback",
	"/api/auth/steam/sign-in",
]);
export const TOO_MANY_SIGN_INS = "too_many_sign_ins";

/** `response`, or for a refused Steam page the way to /login. */
export function steamLimitPage(request: Request, response: Response): Response {
	const { pathname, searchParams } = new URL(request.url);
	if (
		!(
			response.status === 429 &&
			request.method === "GET" &&
			PAGE_PATHS.has(pathname)
		)
	) {
		return response;
	}
	const query = new URLSearchParams({ error: TOO_MANY_SIGN_INS });
	// Only a path on this site: the link is anyone's to write.
	const back = safeReturnPath(searchParams.get("callbackURL"));
	if (back) {
		query.set("callbackURL", back);
	}
	return new Response(null, {
		headers: { "cache-control": "no-store", location: `/login?${query}` },
		status: 302,
	});
}
