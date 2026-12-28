/**
 * Viewer-independent GET endpoints the API marks cacheable (`cacheFor`,
 * public). Web server components read these with `apiGetPublic` (no cookies,
 * shared through Next's data cache for `revalidate` seconds) instead of
 * `apiGet`, which forwards cookies and is `no-store` — one API call per page
 * render for data that is the same for everyone (webperf-public-reads-uncached).
 *
 * Pinned on both sides:
 * - apps/server `src/public-reads.test.ts` requests every `sample` signed out
 *   and checks the response is `Cache-Control: public` for at least
 *   `revalidate` seconds;
 * - apps/web `src/lib/public-reads.test.ts` fails when a page reads a listed
 *   endpoint through `apiGet` / `apiGetOrNull` / `apiGetForPage`.
 */
export interface PublicRead {
	/** Path (no query) of the endpoint; `:param` segments match one segment. */
	path: string;
	/** Seconds Next may reuse a response (≤ the API's `cacheFor`). */
	revalidate: number;
	/** A concrete path that answers 200 on an empty database (server test). */
	sample?: string;
}

export const PUBLIC_READS: readonly PublicRead[] = [
	{ path: "/api/admin/alerts", revalidate: 30, sample: "/api/admin/alerts" },
	{
		path: "/api/casino/leaderboard",
		revalidate: 60,
		sample: "/api/casino/leaderboard",
	},
	// The public Ban Board (#433): the same list for every viewer.
	{ path: "/api/core/bans", revalidate: 60, sample: "/api/core/bans" },
	{
		path: "/api/core/flags/switches",
		revalidate: 30,
		sample: "/api/core/flags/switches",
	},
	// The shop's bundles (#314, #1850).
	{
		path: "/api/commerce/shop/bundles",
		revalidate: 30,
		sample: "/api/commerce/shop/bundles",
	},
	// No sample: an empty database has no bundle.
	{ path: "/api/commerce/shop/bundles/:slug", revalidate: 30 },
	{
		path: "/api/commerce/shop/items",
		revalidate: 30,
		sample: "/api/commerce/shop/items",
	},
	// Titan's big official events of the year (#144).
	{
		path: "/api/events/seasonal",
		revalidate: 60,
		sample: "/api/events/seasonal",
	},
	{
		path: "/api/forum/categories",
		revalidate: 30,
		sample: "/api/forum/categories",
	},
	{ path: "/api/items/catalog", revalidate: 60, sample: "/api/items/catalog" },
	// No sample: an empty database knows no item, so every ref answers 404.
	{ path: "/api/items/catalog/:ref", revalidate: 60 },
	{ path: "/api/items/drops", revalidate: 5, sample: "/api/items/drops" },
	{
		path: "/api/items/drops/summary",
		revalidate: 15,
		sample: "/api/items/drops/summary",
	},
	{ path: "/api/maps", revalidate: 30, sample: "/api/maps" },
	{
		path: "/api/maps/next-update",
		revalidate: 30,
		sample: "/api/maps/next-update",
	},
	{
		path: "/api/maps/covers",
		revalidate: 30,
		sample: "/api/maps/covers",
	},
	{ path: "/api/maps/rows", revalidate: 30, sample: "/api/maps/rows" },
	{ path: "/api/maps/week", revalidate: 30, sample: "/api/maps/week" },
	// No sample: an empty database knows no map, so every name answers 404.
	{ path: "/api/maps/:name", revalidate: 30 },
	// No sample: an empty database knows no item, so every ref answers 404.
	{ path: "/api/market/items/:ref", revalidate: 15 },
	{
		path: "/api/market/listings",
		revalidate: 30,
		sample: "/api/market/listings",
	},
	// The Petdex (#3608).
	{ path: "/api/pets/dex", revalidate: 60, sample: "/api/pets/dex" },
	{
		path: "/api/pets/dex/:slug",
		revalidate: 60,
		sample: "/api/pets/dex/seal",
	},
	// The Weapondex (#4586).
	{ path: "/api/weapons", revalidate: 60, sample: "/api/weapons" },
	{
		path: "/api/weapons/carried",
		revalidate: 60,
		sample: "/api/weapons/carried",
	},
	{
		path: "/api/weapons/missions",
		revalidate: 60,
		sample: "/api/weapons/missions",
	},
	{
		path: "/api/weapons/robots",
		revalidate: 60,
		sample: "/api/weapons/robots",
	},
	{
		path: "/api/weapons/:slug",
		revalidate: 60,
		sample: "/api/weapons/scattergun",
	},
	{
		path: "/api/weapons/:slug/robots",
		revalidate: 60,
		sample: "/api/weapons/scattergun/robots",
	},
	{
		path: "/api/progression/seasons",
		revalidate: 60,
		sample: "/api/progression/seasons",
	},
	{ path: "/api/progression/seasons/:number/leaderboard", revalidate: 60 },
	{ path: "/api/progression/seasons/:number/countries", revalidate: 60 },
	// Not /api/progression/seasons/players/:steamId: a private profile's card
	// depends on the viewer (owner and staff only), so pages read it with apiGet.
	{
		path: "/api/social/levels",
		revalidate: 30,
		sample: "/api/social/levels?ids=76561198000000001",
	},
	{
		path: "/api/social/players",
		revalidate: 60,
		sample: "/api/social/players?ids=76561198000000001",
	},
	// The Titan 3 player card (#967), the same for every viewer (a private
	// profile hides its date for everyone). No sample: an empty database has
	// no profile, so every id answers 404.
	{ path: "/api/social/profiles/:steamId/card", revalidate: 60 },
	// A player's public ban history (#433), the same for every viewer.
	{
		path: "/api/social/profiles/:steamId/bans",
		revalidate: 60,
		sample: "/api/social/profiles/76561198000000001/bans",
	},
	{
		path: "/api/social/streaks",
		revalidate: 60,
		sample: "/api/social/streaks",
	},
	{ path: "/api/servers/costs", revalidate: 60, sample: "/api/servers/costs" },
	{
		path: "/api/workshop/filters",
		revalidate: 60,
		sample: "/api/workshop/filters",
	},
	{
		path: "/api/stats/leaderboards/overall",
		revalidate: 60,
		sample: "/api/stats/leaderboards/overall",
	},
	{
		path: "/api/stats/leaderboards/activity",
		revalidate: 60,
		sample: "/api/stats/leaderboards/activity",
	},
	{
		path: "/api/stats/leaderboards/casino",
		revalidate: 60,
		sample: "/api/stats/leaderboards/casino",
	},
	{
		path: "/api/stats/leaderboards/arcade/:game",
		revalidate: 60,
		sample: "/api/stats/leaderboards/arcade/jackpot",
	},
	{
		path: "/api/stats/leaderboards/bounties",
		revalidate: 60,
		sample: "/api/stats/leaderboards/bounties",
	},
	{
		path: "/api/stats/leaderboards/countries",
		revalidate: 60,
		sample: "/api/stats/leaderboards/countries",
	},
	{
		path: "/api/stats/leaderboards/deathrun",
		revalidate: 60,
		sample: "/api/stats/leaderboards/deathrun",
	},
	{
		path: "/api/stats/leaderboards/dodgeball",
		revalidate: 60,
		sample: "/api/stats/leaderboards/dodgeball",
	},
	{
		path: "/api/stats/leaderboards/missions",
		revalidate: 60,
		sample: "/api/stats/leaderboards/missions",
	},
	{
		path: "/api/stats/leaderboards/missions/board",
		revalidate: 60,
		sample: "/api/stats/leaderboards/missions/board?mission=mvm_coaltown",
	},
	{
		path: "/api/stats/leaderboards/missions/list",
		revalidate: 60,
		sample: "/api/stats/leaderboards/missions/list",
	},
	{
		path: "/api/stats/leaderboards/missions/runs",
		revalidate: 60,
		sample: "/api/stats/leaderboards/missions/runs",
	},
	// No sample: an empty database has no run.
	{ path: "/api/stats/leaderboards/missions/runs/:id", revalidate: 60 },
	{
		path: "/api/stats/leaderboards/missions/stars",
		revalidate: 60,
		sample: "/api/stats/leaderboards/missions/stars?mission=mvm_coaltown",
	},
	{
		path: "/api/stats/leaderboards/pets",
		revalidate: 60,
		sample: "/api/stats/leaderboards/pets",
	},
	{
		path: "/api/stats/leaderboards/playtime",
		revalidate: 60,
		sample: "/api/stats/leaderboards/playtime",
	},
	{
		path: "/api/stats/leaderboards/richest",
		revalidate: 60,
		sample: "/api/stats/leaderboards/richest",
	},
	{ path: "/api/stats/items", revalidate: 5, sample: "/api/stats/items" },
	{
		path: "/api/stats/leaderboards/regions",
		revalidate: 60,
		sample: "/api/stats/leaderboards/regions",
	},
	{
		path: "/api/stats/statistics",
		revalidate: 60,
		sample: "/api/stats/statistics",
	},
	{
		path: "/api/stats/statistics/avatars",
		revalidate: 60,
		sample: "/api/stats/statistics/avatars",
	},
	{
		path: "/api/stats/worldmap",
		revalidate: 60,
		sample: "/api/stats/worldmap",
	},
	// The picture walls (routes/gallery.ts): the same for everybody.
	{ path: "/api/gallery/:set", revalidate: 300, sample: "/api/gallery/weare" },
	// The updates hub (routes/updates.ts): the same for everybody.
	{ path: "/api/updates", revalidate: 60, sample: "/api/updates" },
	{
		path: "/api/updates/facets",
		revalidate: 60,
		sample: "/api/updates/facets",
	},
	{
		path: "/api/updates/sitemap",
		revalidate: 60,
		sample: "/api/updates/sitemap",
	},
	{ path: "/api/updates/rss", revalidate: 300, sample: "/api/updates/rss" },
	// The sitemap listings (routes/seo.ts): public pages only, the same for everybody.
	{ path: "/api/seo/sitemap", revalidate: 600, sample: "/api/seo/sitemap" },
	{
		path: "/api/seo/sitemap/:type",
		revalidate: 600,
		sample: "/api/seo/sitemap/items",
	},
	// No sample: an empty database has no entry or picture, so these answer 404.
	{ path: "/api/updates/:slug", revalidate: 60 },
	{ path: "/api/updates/media/:file", revalidate: 3600 },
	{ path: "/api/updates/patch/:number", revalidate: 60 },
];

const PARAM_SEGMENT = /^:/;

/**
 * Reads for staff or the viewer that look like a public one: "admin" is no
 * update's slug, "found" no weapon's.
 */
const NOT_PUBLIC: readonly string[] = [
	"/api/updates/admin",
	"/api/weapons/found",
];

/** The registry entry for `path` (query string ignored), if any. */
export function findPublicRead(path: string): PublicRead | undefined {
	const route = path.split("?")[0] ?? "";
	if (NOT_PUBLIC.includes(route)) {
		return undefined;
	}
	const segments = route.split("/");
	return PUBLIC_READS.find((entry) => {
		const pattern = entry.path.split("/");
		return (
			pattern.length === segments.length &&
			pattern.every(
				(part, i) =>
					part === segments[i] ||
					(PARAM_SEGMENT.test(part) && Boolean(segments[i]))
			)
		);
	});
}
