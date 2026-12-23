/** The page to come back to after signing in. */
export const currentPath = () =>
	typeof window === "undefined"
		? "/"
		: `${window.location.pathname}${window.location.search}`;

/**
 * URL that starts Steam sign-in (works as a plain link, no JS needed).
 * Kept apart from `auth-client.ts` so sign-in links do not pull the Better
 * Auth client into every route's first-load JS.
 */
export const steamSignInUrl = (callbackURL = "/") =>
	`/api/auth/steam/sign-in?${new URLSearchParams({
		callbackURL,
		// A refused sign-in lands on /login, the page that shows `?error=`
		// (callback pages ignore it), with a button back to the same place.
		errorCallbackURL: `/login?${new URLSearchParams({ callbackURL })}`,
	})}`;
