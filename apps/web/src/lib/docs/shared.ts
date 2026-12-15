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

/** A search hit, as the search endpoint answers it and the docs menu shows it. */
export interface DocsSearchHit {
	/** The page title, heading or sentence that matched, as plain text. */
	content: string;
	id: string;
	type: "heading" | "page" | "text";
	url: string;
}

const QUERY_OR_FRAGMENT = /[?#]/;
const WHITESPACE = /\s+/g;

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

/** titan.tf itself; its subdomains (docs., media., universe.) are ours too. */
const OWN_DOMAIN = "titan.tf";
const SITE_HOSTS = new Set([OWN_DOMAIN, `www.${OWN_DOMAIN}`]);
const HTTP_URL = /^https?:\/\//i;

function parseUrl(href: string): URL | null {
	if (!HTTP_URL.test(href)) {
		return null;
	}
	try {
		return new URL(href);
	} catch {
		return null;
	}
}

/**
 * True for an absolute link to titan.tf or one of its subdomains. Our own
 * pages open in the same tab with no "external" mark, so Back works both
 * ways; only third-party sites (Steam, Discord, GitHub) open a new tab.
 */
export function isOwnUrl(href: string): boolean {
	const url = parseUrl(href);
	if (!url) {
		return false;
	}
	const host = url.hostname.toLowerCase();
	return host === OWN_DOMAIN || host.endsWith(`.${OWN_DOMAIN}`);
}

/**
 * The path of an absolute link to a page of this site (`https://titan.tf/x`
 * gives `/x`), so it loads in place like any other site link; null for any
 * other link.
 */
export function sitePathOf(href: string): string | null {
	const url = parseUrl(href);
	if (!(url && SITE_HOSTS.has(url.hostname.toLowerCase()))) {
		return null;
	}
	return `${url.pathname}${url.search}${url.hash}`;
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

const MARKDOWN_MARKS = /[*_`~]+|\[([^\]]*)\]\([^)]*\)|<\/?[a-zA-Z][^>]*>/g;

/** Text without its Markdown marks, link targets and tags, on one line. */
const unmarked = (text: string): string =>
	text
		.replace(MARKDOWN_MARKS, (_match, linkText?: string) => linkText ?? "")
		.replace(WHITESPACE, " ")
		.trim();

/** The line under a table's header row: only pipes, dashes, colons, spaces. */
const TABLE_RULE = /^[\s|:-]*-[\s|:-]*$/;

/**
 * The index keeps a whole table as one hit, pipes and all. Show one row of
 * it as a sentence ("Jackpot, !jackpot, $0.10 to $5,000"): the first row
 * with a word of the query, else the first row. Other text passes through.
 */
function tableRow(content: string, query: string): string {
	const lines = content.split("\n");
	const rule = lines.findIndex((line) => TABLE_RULE.test(line));
	if (rule < 1 || !lines[rule - 1]?.includes("|")) {
		return content;
	}
	const rows = lines
		.slice(rule + 1)
		.filter((line) => line.includes("|"))
		.map((line) =>
			line
				.split("|")
				.map(unmarked)
				.filter((cell) => cell.length > 0)
				.join(", ")
		);
	const words = query.toLowerCase().split(" ").filter(Boolean);
	return (
		rows.find((row) =>
			words.some((word) => row.toLowerCase().includes(word))
		) ??
		rows[0] ??
		""
	);
}

/**
 * A search hit as plain text: the index stores Markdown-ish text (bold
 * marks, backticks, links, tables, the odd tag), shown here without the
 * marks. Empty when nothing readable is left (a picture, a bare tag).
 */
export function plainSnippet(content: string, query = ""): string {
	return unmarked(tableRow(content, query));
}
