/**
 * Paths of the player docs inside the web app (`/docs`). Pure helpers, safe
 * to import from client components (no content, no fumadocs runtime).
 *
 * The pages come from `apps/fumadocs/content/docs` (src/lib/docs/source.ts);
 * until the switch the separate docs app serves the same files on its own
 * origin, under the same `/docs/...` paths.
 */

/** Where the docs live in this app. Docs pages link to each other under it. */
export const DOCS_ROUTE = "/docs";

/** The search endpoint of the docs (src/app/(site)/docs/search/route.ts). */
export const DOCS_SEARCH_ROUTE = `${DOCS_ROUTE}/search`;

/** Largest number of results the search endpoint returns. */
export const DOCS_SEARCH_LIMIT = 20;

/** Longest query the search endpoint accepts; longer ones are cut. */
export const DOCS_SEARCH_MAX_QUERY = 100;

const QUERY_OR_FRAGMENT = /[?#]/u;
const WHITESPACE = /\s+/gu;

/** The path of a URL or href without its query string and fragment. */
function pathOnly(href: string): string {
	return href.split(QUERY_OR_FRAGMENT, 1)[0] ?? "";
}

/** True for `/docs` and every page below it (`/docs/casino/jackpot`). */
export function isDocsPath(pathname: string): boolean {
	const path = pathOnly(pathname);
	return path === DOCS_ROUTE || path.startsWith(`${DOCS_ROUTE}/`);
}

/**
 * True when the sidebar entry `url` is the page at `pathname`. A trailing
 * slash, a query string or a fragment never make two pages different.
 */
export function isSamePage(url: string, pathname: string): boolean {
	const normalize = (value: string) => {
		const path = pathOnly(value);
		return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
	};
	return normalize(url) === normalize(pathname);
}

/**
 * Whether a link in the docs content stays in this app (rendered with
 * Next's `<Link>`): a path on this origin, not `//host`, not a scheme URL,
 * not a bare fragment.
 */
export function isAppPath(href: string): boolean {
	return href.startsWith("/") && !href.startsWith("//");
}

/**
 * Normalise a search query from the URL: trimmed, inner whitespace folded,
 * at most DOCS_SEARCH_MAX_QUERY characters. Empty means "no search".
 */
export function normalizeSearchQuery(raw: string | null | undefined): string {
	return (raw ?? "")
		.replace(WHITESPACE, " ")
		.trim()
		.slice(0, DOCS_SEARCH_MAX_QUERY)
		.trim();
}

/** The result limit asked for in the URL, kept within 1..DOCS_SEARCH_LIMIT. */
export function searchLimit(raw: string | null | undefined): number {
	const value = Number(raw);
	if (!Number.isInteger(value) || value < 1) {
		return DOCS_SEARCH_LIMIT;
	}
	return Math.min(value, DOCS_SEARCH_LIMIT);
}

const MARKDOWN_MARKS =
	/[*_`~]+|\[(?<linkText>[^\]]*)\]\([^)]*\)|<\/?[a-zA-Z][^>]*>/gu;

/**
 * A search hit as plain text: the index stores Markdown-ish text (bold
 * marks, backticks, links, the odd tag), shown here without the marks.
 */
export function plainSnippet(content: string): string {
	return content
		.replace(MARKDOWN_MARKS, (_match, linkText?: string) => linkText ?? "")
		.replace(WHITESPACE, " ")
		.trim();
}
