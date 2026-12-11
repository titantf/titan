import { cookies } from "next/headers";
import { cache } from "react";

import { apiGetOrNull } from "@/lib/api";
import type { Me } from "@/lib/types";

/**
 * Names of the Better Auth session cookie: `advanced.cookiePrefix` of
 * `createAuth` (packages/auth/src/index.ts) plus `.session_token`, with the
 * `__Secure-` prefix when the site runs on https. `session.test.ts` derives
 * both from the auth package's source and from Better Auth itself, so a
 * rename fails that test instead of signing everybody out here.
 */
export const SESSION_COOKIE_NAMES = [
	"hype.session_token",
	"__Secure-hype.session_token",
] as const;

/** True when the request carries a session cookie under either name. */
export const hasSessionCookie = (store: {
	has: (name: string) => boolean;
}): boolean => SESSION_COOKIE_NAMES.some((name) => store.has(name));

/**
 * Signed-in user for server components, deduplicated per request. Without a
 * session cookie nobody can be signed in, so the answer is `null` without
 * calling the API (every anonymous page view and crawler would otherwise
 * wait on `/api/core/viewer` before any HTML is sent).
 * Gate pages on the server and pass data down as `initialData`:
 * @example
 * const me = await getMe();
 * if (!me) return <SignInRequired callbackURL="/orders" />;
 */
export const getMe = cache(async (): Promise<Me | null> => {
	if (!hasSessionCookie(await cookies())) {
		return null;
	}
	return apiGetOrNull<Me>("/api/core/viewer");
});
