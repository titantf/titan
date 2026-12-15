// What the staff console sidebar remembers, in cookies so the server renders
// the saved state and nothing flips after load: the rail open or collapsed,
// and which nav groups are folded. Apart from the site's own `sidebar_state`.

/** Open ("true") or collapsed ("false") desktop sidebar. */
export const ADMIN_SIDEBAR_COOKIE = "admin_sidebar";
/** Titles of the folded nav groups, comma separated. */
export const ADMIN_GROUPS_COOKIE = "admin_nav_folded";

const YEAR = 60 * 60 * 24 * 365;

/** Folded group titles from the cookie value (unknown titles do no harm). */
export function parseFolded(value: string | undefined): string[] {
	if (!value) {
		return [];
	}
	try {
		return decodeURIComponent(value)
			.split(",")
			.map((t) => t.trim())
			.filter(Boolean);
	} catch {
		return [];
	}
}

/** Saves the folded group titles (browser only). */
export function saveFolded(titles: string[]) {
	const value = encodeURIComponent(titles.join(","));
	// biome-ignore lint/suspicious/noDocumentCookie: one small preference, read by the server layout.
	document.cookie = `${ADMIN_GROUPS_COOKIE}=${value}; path=/; max-age=${YEAR}; samesite=lax`;
}
