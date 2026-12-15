/**
 * Cache headers of the app icons (app/favicon.ico, app/icon.svg,
 * app/apple-icon.png), set in proxy.ts; Next itself sends max-age=0.
 *
 * Every page links them with a hash of the file's content in the query
 * (`/icon.svg?icon.<hash>.svg`), so the icon file is the one source of its
 * version: a new icon is a new URL on the next page load. A hashed URL never
 * changes content, so browsers and the CDN keep it for a year. The bare paths
 * (asked for by browsers, feed readers and crawlers that do not read the
 * page) are kept for an hour, so a new icon reaches them soon as well.
 */

const ICONS: Record<string, { name: string; ext: string }> = {
	"/apple-icon.png": { ext: "png", name: "apple-icon" },
	"/favicon.ico": { ext: "ico", name: "favicon" },
	"/icon.svg": { ext: "svg", name: "icon" },
};

export const HASHED_ICON_CACHE = "public, max-age=31536000, immutable";
export const BARE_ICON_CACHE = "public, max-age=3600";

/** Next's hash: `<name>.<hash>.<ext>` (Turbopack) or `<hash>` (webpack). */
const WEBPACK_HASH = /^[0-9a-f]{16}$/;
const TURBOPACK_HASH = /^([\w-]+)\.[\w-]+\.(\w+)$/;

/**
 * Is the query only Next's hash of this icon? It is a lone key without a
 * value; read from the parsed query, since the server re-serializes it.
 */
function isHashQuery(
	query: URLSearchParams,
	icon: { name: string; ext: string }
) {
	const entries = [...query.entries()];
	if (entries.length !== 1) {
		return false;
	}
	const [key, value] = entries[0] ?? ["", ""];
	if (value !== "") {
		return false;
	}
	if (WEBPACK_HASH.test(key)) {
		return true;
	}
	const match = TURBOPACK_HASH.exec(key);
	return match?.[1] === icon.name && match[2] === icon.ext;
}

/** The Cache-Control of an icon request, or null when the path is not an icon. */
export function iconCacheControl(
	pathname: string,
	query: URLSearchParams
): string | null {
	const icon = ICONS[pathname];
	if (!icon) {
		return null;
	}
	return isHashQuery(query, icon) ? HASHED_ICON_CACHE : BARE_ICON_CACHE;
}
