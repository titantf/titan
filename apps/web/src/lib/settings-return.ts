/**
 * The page of a section to come back to after signing in: `requested` (the
 * `x-request-path` header that `proxy.ts` sets) with its filters, or the
 * section's home for any other address.
 */
export function sectionReturnPath(
	requested: string | null | undefined,
	home: string
): string {
	const path = requested ?? "";
	return path === home ||
		path.startsWith(`${home}/`) ||
		path.startsWith(`${home}?`)
		? path
		: home;
}

/** Where the settings sign-in redirect returns when the requested page is unknown. */
export const SETTINGS_HOME = "/settings";

/**
 * The settings page to come back to after signing in. `requested` is the
 * `x-request-path` header that `proxy.ts` sets (path and query of the page
 * asked for). Only a page under /settings is kept, so the Discord bot's
 * "Link my accounts" button (/settings/connections) lands on Connections
 * after sign-in instead of the settings home.
 */
export function settingsReturnPath(
	requested: string | null | undefined
): string {
	return sectionReturnPath(requested, SETTINGS_HOME);
}
