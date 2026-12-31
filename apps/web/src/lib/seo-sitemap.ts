// The chunked sitemap, pure parts: the files the index lists, how a file
// name reads back, the canonical path of each listed collection's pages, the
// section pages and their dates, and the XML. The routes are
// app/sitemap.xml/route.ts (the index) and app/sitemap/[name]/route.ts (one
// file); the data comes from lib/seo-sitemap-data.ts.
import { petPagePath } from "@hype/contracts/pets/picture";
import { EGG_SPECIES } from "@hype/contracts/pets/species";
import {
	type SeoSitemapChunk,
	SITEMAP_COLLECTIONS,
	SITEMAP_PAGE_MAX,
	type SitemapCollection,
} from "@hype/contracts/seo-sitemap";
import { SHOP_SEASONAL_PATH } from "@hype/contracts/shop-paths";

import { ARCADE_BOARD_PATHS } from "@/config/arcade-boards";
import { EVENTS_PAGES } from "@/config/events-pages";
import { LISTED_FEED_PATHS } from "@/config/forum-pages";
import { TITLES_PAGES } from "@/config/titles-pages";

import { isDisallowed } from "./seo-robots";

/** Files built on the web side: nav sections, docs, the updates hub. */
export const STATIC_SITEMAPS = ["sections", "docs", "updates"] as const;
export type StaticSitemap = (typeof STATIC_SITEMAPS)[number];

/** One URL of a sitemap file. */
export interface SitemapUrl {
	lastModified: string;
	/** Absolute URL. */
	loc: string;
}

/** One file of the sitemap index. */
export interface SitemapFile {
	lastModified: string;
	/** File name without `.xml` ("sections", "profiles-3"). */
	name: string;
}

export type SitemapTarget =
	| { kind: "static"; name: StaticSitemap }
	| { kind: "collection"; page: number; type: SitemapCollection };

interface CollectionPages {
	/** Canonical path of one page from the listing's id. */
	path: (id: string) => string;
	/** The section page that must be in the sitemap for these to be. */
	section: string;
}

const segment = (id: string) => encodeURIComponent(id);

/** The canonical path of every listed collection's pages. */
export const COLLECTION_PAGES: Readonly<
	Record<SitemapCollection, CollectionPages>
> = {
	battlepasses: {
		path: (id) => `/battlepass/${segment(id)}`,
		section: "/battlepass",
	},
	calendar: { path: (id) => `/calendar/${id}`, section: "/calendar" },
	"catalog-items": {
		path: (id) => `/items/${segment(id)}`,
		section: "/items",
	},
	events: { path: (id) => `/events/${id}`, section: "/events" },
	"forum-categories": {
		path: (id) => `/forum/category/${id}`,
		section: "/forum",
	},
	"forum-threads": { path: (id) => `/forum/thread/${id}`, section: "/forum" },
	guilds: { path: (id) => `/guilds/${segment(id)}`, section: "/guilds" },
	items: { path: (id) => `/market/${id}`, section: "/market" },
	maps: { path: (id) => `/maps/${segment(id)}`, section: "/maps" },
	"mvm-missions": {
		path: (id) => `/missions/${segment(id)}`,
		section: "/missions",
	},
	profiles: { path: (id) => `/u/${id}`, section: "/profiles" },
	servers: { path: (id) => `/servers/${id}`, section: "/servers" },
	"support-topics": {
		path: (id) => `/support/topics/${id}`,
		section: "/support/topics",
	},
	votes: { path: (id) => `/forum/votes/${id}`, section: "/forum/votes" },
	workshop: { path: (id) => `/workshop/${id}`, section: "/workshop" },
	"workshop-collections": {
		path: (id) => `/workshop/collections/${id}`,
		section: "/workshop/collections",
	},
	"workshop-contracts": {
		path: (id) => `/workshop/contracts/${id}`,
		section: "/workshop/contracts",
	},
};

/** The pages every arcade game has: how it is fair, and its past rounds. */
const gamePages = (game: string) => [
	`/arcade/${game}/fair`,
	`/arcade/${game}/history`,
];

/**
 * Public pages the nav does not link, listed when their parent section is.
 * Left out on purpose: /gradient, a hidden page with no menu entry.
 */
export const SECTION_EXTRAS: Readonly<Record<string, readonly string[]>> = {
	"/activity": ["/feed/recent", "/feed/players", "/feed/news"],
	"/apply": ["/apply/candidates"],
	"/arcade/bingo": gamePages("bingo"),
	"/arcade/blackjack": gamePages("blackjack"),
	"/arcade/breakthesafe": gamePages("breakthesafe"),
	"/arcade/coinflips": gamePages("coinflips"),
	"/arcade/crash": gamePages("crash"),
	"/arcade/farm": [
		"/arcade/farm/defence",
		"/arcade/farm/guilds",
		"/arcade/farm/world",
	],
	"/arcade/jackpot": gamePages("jackpot"),
	"/arcade/lottery": gamePages("lottery"),
	"/arcade/mines": gamePages("mines"),
	"/arcade/plinko": gamePages("plinko"),
	"/arcade/poker": [...gamePages("poker"), "/arcade/poker/practice"],
	"/arcade/roulette": gamePages("roulette"),
	"/arcade/slide": gamePages("slide"),
	"/events": [EVENTS_PAGES.past.path],
	"/forum": LISTED_FEED_PATHS,
	"/guilds": ["/guilds/discover"],
	"/leaderboards/arcade": ARCADE_BOARD_PATHS,
	"/missions": ["/missions/runs"],
	"/titles": [TITLES_PAGES.weekly.path],
	"/market": ["/market/bundles"],
	"/pets": EGG_SPECIES.map(petPagePath),
	"/servers": ["/servers/disconnects"],
	"/shop": [SHOP_SEASONAL_PATH, "/bank"],
	"/stats": ["/stats/games", "/stats/servers", "/stats/players", "/stats/chat"],
	"/supply": ["/supply/exclusives", "/supply/stock"],
	"/updates": ["/blog"],
};

/**
 * Nav pages that carry a noindex tag (search, chat, a player's own lists):
 * crawlers may fetch them, but the sitemap must not ask for them to be indexed.
 */
export const NOINDEX_SECTIONS: ReadonlySet<string> = new Set([
	"/chat",
	"/chemistry",
	"/collection",
	"/dailies",
	"/events/my",
	"/events/participated",
	"/forum/votes/mine",
	"/helpers",
	"/inventory",
	"/inventory/tickets",
	// It only sends a visitor on: its boards are listed themselves.
	"/leaderboards",
	"/loadout",
	"/loadout/website",
	"/market/orders",
	"/mileage",
	"/promotions",
	"/referrals",
	"/search",
	"/support/report",
	"/theme",
	"/trading",
	"/win-run",
	"/wishlist",
	"/workshop/collections/mine",
	"/workshop/contracts/mine",
	"/workshop/favourites",
	"/workshop/favourites/collections",
	"/workshop/mine",
]);

/** Sections whose page shows a collection: they change when it does. */
const SECTION_COLLECTIONS: Readonly<
	Record<string, readonly SitemapCollection[]>
> = {
	"/battlepass": ["battlepasses"],
	"/calendar": ["calendar"],
	"/events": ["events"],
	[EVENTS_PAGES.past.path]: ["events"],
	"/forum": ["forum-threads"],
	...Object.fromEntries(
		LISTED_FEED_PATHS.map((path) => [path, ["forum-threads"] as const])
	),
	"/forum/votes": ["votes"],
	"/guilds": ["guilds"],
	"/items": ["catalog-items"],
	"/missions": ["mvm-missions"],
	"/missions/runs": ["mvm-missions"],
	"/maps": ["maps"],
	"/market": ["items"],
	"/profiles": ["profiles"],
	"/servers": ["servers"],
	"/support/topics": ["support-topics"],
	"/workshop": ["workshop"],
	"/workshop/collections": ["workshop-collections"],
	"/workshop/contracts": ["workshop-contracts"],
};

/** A collection page's file name ("profiles-3"). */
export const collectionFileName = (type: SitemapCollection, page: number) =>
	`${type}-${page}`;

const COLLECTION_FILE = /^([a-z-]+?)-([1-9]\d*)$/;

/** What `/sitemap/<file>` holds, or null when no such file can exist. */
export function parseSitemapFile(file: string): SitemapTarget | null {
	if (!file.endsWith(".xml")) {
		return null;
	}
	const name = file.slice(0, -".xml".length);
	if ((STATIC_SITEMAPS as readonly string[]).includes(name)) {
		return { kind: "static", name: name as StaticSitemap };
	}
	const match = COLLECTION_FILE.exec(name);
	const type = match?.[1] as SitemapCollection | undefined;
	const page = Number(match?.[2]);
	if (
		!(type && SITEMAP_COLLECTIONS.includes(type)) ||
		page > SITEMAP_PAGE_MAX
	) {
		return null;
	}
	return { kind: "collection", page, type };
}

/**
 * Section pages for the sitemap: the nav's (config/sitemap-paths.ts) without
 * filtered views (`?`), noindex pages or anything robots.txt disallows, plus
 * the extras of the sections that are in.
 */
export function sectionPaths(navPaths: readonly string[]): string[] {
	const paths = new Set<string>();
	for (const path of navPaths) {
		if (
			path.includes("?") ||
			NOINDEX_SECTIONS.has(path) ||
			isDisallowed(path)
		) {
			continue;
		}
		paths.add(path);
		for (const extra of SECTION_EXTRAS[path] ?? []) {
			paths.add(extra);
		}
	}
	return [...paths];
}

/** True when a collection's section is in the sitemap (not held off). */
export const collectionListed = (
	type: SitemapCollection,
	sections: ReadonlySet<string>
): boolean => sections.has(COLLECTION_PAGES[type].section);

const newest = (dates: readonly string[]): string | null =>
	dates.reduce<string | null>(
		(best, at) =>
			best === null || Date.parse(at) > Date.parse(best) ? at : best,
		null
	);

/**
 * Each section with its last change: the newest entry of the collection it
 * shows, the home page the newest of all, the updates their newest entry,
 * and every other page the build that made it.
 */
export function datedSections(
	paths: readonly string[],
	chunks: readonly SeoSitemapChunk[],
	updatesNewest: string | null,
	builtAt: string
): { lastModified: string; path: string }[] {
	const byType = (types: readonly SitemapCollection[]) =>
		newest(
			chunks.filter((c) => types.includes(c.type)).map((c) => c.lastModified)
		);
	const everything = newest([
		builtAt,
		...chunks.map((c) => c.lastModified),
		...(updatesNewest ? [updatesNewest] : []),
	]);
	return paths.map((path) => {
		let at: string | null = null;
		if (path === "/") {
			at = everything;
		} else if (path === "/updates" || path === "/blog") {
			at = updatesNewest;
		} else if (SECTION_COLLECTIONS[path]) {
			at = byType(SECTION_COLLECTIONS[path]);
		}
		return { lastModified: at ?? builtAt, path };
	});
}

/** Newest date of a file's URLs (its line in the index). */
export const newestOf = (urls: readonly SitemapUrl[]): string | null =>
	newest(urls.map((u) => u.lastModified));

const XML_ESCAPES: Readonly<Record<string, string>> = {
	'"': "&quot;",
	"&": "&amp;",
	"'": "&apos;",
	"<": "&lt;",
	">": "&gt;",
};
const XML_SPECIAL = /["&'<>]/g;

const escapeXml = (text: string) =>
	text.replace(XML_SPECIAL, (ch) => XML_ESCAPES[ch] ?? ch);

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>';
const SITEMAP_NS = "http://www.sitemaps.org/schemas/sitemap/0.9";

/** A `<urlset>` file. */
export function renderUrlset(urls: readonly SitemapUrl[]): string {
	const body = urls
		.map(
			(u) =>
				`<url><loc>${escapeXml(u.loc)}</loc><lastmod>${escapeXml(u.lastModified)}</lastmod></url>`
		)
		.join("\n");
	return `${XML_HEAD}\n<urlset xmlns="${SITEMAP_NS}">\n${body}\n</urlset>\n`;
}

/** The `<sitemapindex>` of the files, each at `<base>/sitemap/<name>.xml`. */
export function renderIndex(
	base: string,
	files: readonly SitemapFile[]
): string {
	const body = files
		.map(
			(f) =>
				`<sitemap><loc>${escapeXml(sitemapFileUrl(base, f.name))}</loc><lastmod>${escapeXml(f.lastModified)}</lastmod></sitemap>`
		)
		.join("\n");
	return `${XML_HEAD}\n<sitemapindex xmlns="${SITEMAP_NS}">\n${body}\n</sitemapindex>\n`;
}

/** Address of one sitemap file. */
export const sitemapFileUrl = (base: string, name: string) =>
	`${base}/sitemap/${name}.xml`;

const LOC = /<loc>([^<]+)<\/loc>/g;
const XML_UNESCAPES: Readonly<Record<string, string>> = Object.fromEntries(
	Object.entries(XML_ESCAPES).map(([ch, entity]) => [entity, ch])
);
const XML_ENTITY = /&(?:quot|amp|apos|lt|gt);/g;

/** Every `<loc>` of a sitemap or sitemap index, unescaped. */
export const readLocs = (xml: string): string[] =>
	[...xml.matchAll(LOC)].map((m) =>
		(m[1] ?? "").replace(XML_ENTITY, (e) => XML_UNESCAPES[e] ?? e)
	);
