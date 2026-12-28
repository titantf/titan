/**
 * How long a read may take before somebody gets a clear answer instead of a
 * page that hangs. The API stops waiting first (`READ_TIMEOUT`); the website (its
 * server and the browser) gives up a little later, for the case that no answer
 * comes at all.
 */
export const READ_LIMIT_MS = 15_000;
/** The website's own limit: longer, so the API's clear answer wins. */
export const PAGE_READ_LIMIT_MS = 20_000;
/** The website's limit for the reads the API gives all the time they need. */
export const LONG_READ_LIMIT_MS = 60_000;
/** Error code (503) of a read that took too long. */
export const READ_TIMEOUT_CODE = "READ_TIMEOUT";

/** Sitemap listings: thousands of rows, asked for by crawlers only. */
const LONG_READ_PREFIX = "/api/seo/sitemap";
/** Everything the site holds about a player, built while it is downloaded (#4579). */
const EXPORT_PREFIX = "/api/core/account/export/";
/** A ledger as one file. */
const FILE_SUFFIX = "/csv";

/** Reads that take long on purpose; `path` may have a query string. */
export function isLongRead(path: string): boolean {
	const route = path.split("?")[0] ?? "";
	return (
		route.startsWith(LONG_READ_PREFIX) ||
		route.startsWith(EXPORT_PREFIX) ||
		route.endsWith(FILE_SUFFIX)
	);
}

/** How long the website waits for the first sign of an answer to this read. */
export const readLimitOf = (path: string): number =>
	isLongRead(path) ? LONG_READ_LIMIT_MS : PAGE_READ_LIMIT_MS;
