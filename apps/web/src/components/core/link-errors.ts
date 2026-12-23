/**
 * Better Auth sends a failed Discord/GitHub link back to the page it started
 * from with `?error=<code>`. Every code gets a reason the player can act on,
 * and unknown ones keep the code so a screenshot is enough to trace it (#786).
 */

// A link approved in another browser or app now finishes there once that
// browser is signed in as the same player, so what is left is a timeout.
const SAME_BROWSER =
	"Linking timed out. Try again and approve it within 10 minutes.";

const LINK_ERRORS: Record<string, string> = {
	access_denied: "Linking was cancelled. Try again and choose Authorize.",
	account_already_linked_to_different_user:
		"That account is already linked to another titan.tf player.",
	invalid_code:
		"The sign-in code expired before it reached titan.tf. Try again.",
	link_other_account:
		"The browser that finished linking is signed in to another titan.tf account. Sign in there with the Steam account you started from, then try again.",
	no_code: "The sign-in did not come back complete. Try again.",
	state_mismatch: SAME_BROWSER,
	state_not_found: SAME_BROWSER,
	state_security_mismatch: SAME_BROWSER,
	unable_to_get_user_info:
		"Could not read your account from the provider. Wait a minute and try again.",
	unable_to_link_account:
		"Your titan.tf sign-in ended while linking. Sign in with Steam again, then link it again.",
};

/** The toast text for a link that came back with `?error=<code>`. */
export function linkErrorMessage(code: string): string {
	const known = Object.hasOwn(LINK_ERRORS, code)
		? LINK_ERRORS[code]
		: undefined;
	if (known) {
		return known;
	}
	const shown = code.replace(/[^\w-]/g, "").slice(0, 64) || "unknown";
	return `Linking didn't finish (${shown}). Please try again.`;
}

/** "//host" at the start of a path would be another site's address. */
const LEADING_SLASHES = /^\/{2,}/;

/**
 * The page and query of an address, without what a failed link added. Always
 * a path of this site, so a link never comes back to another one.
 */
export function withoutLinkError(href: string): string {
	const url = new URL(href);
	url.searchParams.delete("error");
	url.searchParams.delete("error_description");
	return `${url.pathname.replace(LEADING_SLASHES, "/")}${url.search}`;
}
