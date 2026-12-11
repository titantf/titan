/**
 * URL that starts Steam sign-in (works as a plain link, no JS needed).
 * Kept apart from `auth-client.ts` so sign-in links do not pull the Better
 * Auth client into every route's first-load JS.
 */
export const steamSignInUrl = (callbackURL = "/") =>
	`/api/auth/steam/sign-in?callbackURL=${encodeURIComponent(callbackURL)}`;
