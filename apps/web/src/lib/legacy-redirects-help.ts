// Old addresses of the Help Center (titantf/titan#841): its articles are docs
// pages now, so every article, topic and old short link leads to the page
// that has the answer. The articles are in help-articles.ts. Spread into
// LEGACY_REDIRECTS (legacy-redirects.ts); order matters, the catch-all is
// last. next.config.ts loads this file.
import { HELP_ARTICLES } from "./help-articles";

/** Where an old address goes that has no page of its own any more. */
export const HELP_HOME = "/docs/help";

/** The old topics, by the id in their address, with their docs section. */
export const HELP_TOPICS: Record<string, string> = {
	// Getting Started
	"6b17c12ec0fdef37b62bafb6": "/docs/getting-started",
	// Website
	"6b17c12ec0fdef37b62bafb7": "/docs/help/website",
	// Administration
	"6b17c12ec0fdef37b62bafb8": "/docs/help/applications",
	// Events
	"6b17c12ec0fdef37b62bafb9": "/docs/community/events",
	// Titan+
	"6b17c12ec0fdef37b62bafba": "/docs/economy/titan-plus",
	// Reports
	"6b17c12ec0fdef37b62bafbb": "/docs/help/reporting",
	// Bans
	"6b17c12ec0fdef37b62bafbc": "/docs/help/bans",
	// Development
	"6b17c12ec0fdef37b62bafbd": "/docs/developer",
	// Servers & Maps
	"6b17c12ec0fdef37b62bafbe": "/docs/servers",
	// Progression
	"6b17c12ec0fdef37b62bafbf": "/docs/progression",
	// Store
	"6b17c12ec0fdef37b62bafc0": "/docs/economy/buying",
	// Gems & Credits
	"6b17c12ec0fdef37b62bafc1": "/docs/economy",
	// Troubleshoot
	"6b17c12ec0fdef37b62bafc3": "/docs/help/troubleshooting",
	// Account & Settings
	"6b1a1de4ff5297bf5475d8a5": "/docs/getting-started/account",
	// Market & Trading
	"6b1a1de4ff5297bf5475d8a6": "/docs/economy/market",
	// Arcade
	"6b1a1de4ff5297bf5475d8a7": "/docs/casino",
	// Community
	"6b1a1de4ff5297bf5475d8a8": "/docs/community",
};

/**
 * The Help Center's own search (`/help/topics/all?q=map`) is the site search.
 * Next keeps the query string, so the words are searched there.
 */
export const HELP_SEARCH_REDIRECT = {
	destination: "/search",
	has: [{ key: "q", type: "query" as const }],
	source: "/help/topics/:topic",
};

/**
 * [old path, docs page], first match wins. The `:old(...)` parts are on
 * purpose: Next adds every source without a pattern to the type of a link
 * (typedRoutes), so hundreds of plain ones make the type check of the site
 * much slower. A source with a pattern is left out of that type.
 */
export const HELP_REDIRECTS: [string, string][] = [
	// /help/article/7, /help/article/7/edit and the older /help/edit/7,
	// /help/article/edit/7 and /support/article/7.
	...HELP_ARTICLES.flatMap(({ href, number }): [string, string][] => [
		[`/help/:old(article|edit)/${number}/:path*`, href],
		[`/help/article/:old(edit)/${number}`, href],
		[`/support/:old(article)/${number}`, href],
	]),
	["/support/article/:number(\\d+)", HELP_HOME],
	...Object.entries(HELP_TOPICS).map(([id, page]): [string, string] => [
		`/help/:old(topics)/${id}`,
		page,
	]),
	// Printed in game when a player has no copy of the map (pure.sp).
	["/missing-map", "/docs/help/troubleshooting#missing-map"],
	// The old short link for a game that crashes: no article of its own any more.
	["/crash", "/docs/help/troubleshooting"],
	// The Help home, "write an article", other lists and deleted articles.
	["/help/:path*", HELP_HOME],
];
