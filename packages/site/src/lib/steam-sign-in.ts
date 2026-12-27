type Address = Pick<Location, "hash" | "pathname" | "search">;

const pathOf = ({ hash, pathname, search }: Address) =>
	`${pathname}${search}${hash}`;

/** The page to come back to after signing in, its #part included. */
export const currentPath = () =>
	typeof window === "undefined" ? "/" : pathOf(window.location);

/**
 * Where a sign-in link pressed at the address `here` comes back to. A link
 * back to the page it is on keeps what the address holds when it is pressed:
 * the filters, the open item, and the #comment, which no server sees. A link
 * to another page, or to another view of this one, stays as it is.
 */
export function returnHere(callbackURL: string, here: Address): string {
	const asked = new URL(callbackURL, "https://titan.tf");
	if (asked.hash) {
		return callbackURL;
	}
	// A redirect to /login leaves the #part of the page asked for on /login.
	if (here.pathname === "/login" && here.hash) {
		const wanted = new URLSearchParams(here.search).get("callbackURL");
		return wanted === callbackURL ? `${callbackURL}${here.hash}` : callbackURL;
	}
	const sameView =
		asked.search === "" ||
		asked.searchParams.toString() ===
			new URLSearchParams(here.search).toString();
	return asked.pathname === here.pathname && sameView
		? pathOf(here)
		: callbackURL;
}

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

/** The same link, aimed when it is pressed (`returnHere`). */
export const signInUrlHere = (callbackURL: string) =>
	steamSignInUrl(returnHere(callbackURL, window.location));
