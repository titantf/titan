// What crawlers are asked to leave alone (app/robots.ts), and the matcher the
// sitemap uses so it never lists a page robots.txt disallows. Pages that only
// carry a noindex tag (search, a player's inventory, the checkout's return
// page) stay crawlable on purpose: a crawler must fetch a page to read its
// noindex, and a blocked URL can still be listed from links to it.
import type { MetadataRoute } from "next";

/**
 * Disallowed path patterns, in robots.txt syntax: a prefix of the path and
 * query, where `*` stands for any run of characters.
 */
export const ROBOTS_DISALLOW: readonly string[] = [
	// Staff, the API (auth callbacks included) and the account's own pages.
	"/admin",
	"/api/",
	"/settings",
	"/tickets",
	"/billing",
	"/orders",
	"/cart",
	"/notifications",
	"/messages",
	"/insights",
	"/login",
	"/two-step",
	// Private pages behind sign-in: sponsored-server invoices (and their print
	// view) and one candidate's application. They carry noindex too. The list of
	// candidates (/apply/candidates) is public.
	"/servers/sponsored/invoices",
	"/apply/candidates/",
	// The internal renderer (pictures for cards and the game).
	"/render/",
	// Design previews.
	"/*-preview",
	// Made-up addresses. A loading screen lays out sample rows unseen, and the
	// first HTML of a page holds their links (*samples.ts). A sample's id starts
	// with "sample-", with 16 zeros or with a SteamID no account can have. The
	// zeros are named per page: some real events start with them too.
	"/*/sample-",
	"/forum/category/0000000000000000",
	"/forum/thread/0000000000000000",
	"/profiles/0000000000000000",
	"/u/765611900",
	// A list re-sorted or read from a cursor shows the same pages as the list
	// itself. `page=` stays open: each page holds other entries.
	"/*?sort=",
	"/*&sort=",
	"/*?cursor=",
	"/*&cursor=",
];

/**
 * Seconds a crawler is asked to wait between two pages. Without it one crawler
 * opened about 170 profiles a minute from one address, over the API's limit
 * for a visitor (titantf/titan#1577). Google sets its own pace and ignores it.
 */
export const CRAWL_DELAY_SECONDS = 2;

const SPECIAL = /[.+?^${}()|[\]\\]/g;

const toRegExp = (pattern: string): RegExp =>
	new RegExp(`^${pattern.replace(SPECIAL, "\\$&").replaceAll("*", ".*")}`);

const RULES = ROBOTS_DISALLOW.map(toRegExp);

/** True when robots.txt asks crawlers not to fetch `path` (path and query). */
export const isDisallowed = (path: string): boolean =>
	RULES.some((rule) => rule.test(path));

const TRAILING_SLASH = /\/$/;

/** robots.txt for the site at `appUrl` (app/robots.ts passes the app URL). */
export function robotsFor(appUrl: string): MetadataRoute.Robots {
	const base = appUrl.replace(TRAILING_SLASH, "");
	return {
		rules: {
			allow: "/",
			crawlDelay: CRAWL_DELAY_SECONDS,
			disallow: [...ROBOTS_DISALLOW],
			userAgent: "*",
		},
		// The sitemap index: sections, docs, updates and every public detail page.
		sitemap: `${base}/sitemap.xml`,
	};
}
