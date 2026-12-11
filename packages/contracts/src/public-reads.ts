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
	{
		path: "/api/core/flags/switches",
		revalidate: 30,
		sample: "/api/core/flags/switches",
	},
	{
		path: "/api/commerce/shop/items",
		revalidate: 30,
		sample: "/api/commerce/shop/items",
	},
	{
		path: "/api/forum/categories",
		revalidate: 30,
		sample: "/api/forum/categories",
	},
	{ path: "/api/items/drops", revalidate: 5, sample: "/api/items/drops" },
	{
		path: "/api/items/drops/summary",
		revalidate: 15,
		sample: "/api/items/drops/summary",
	},
	{ path: "/api/maps", revalidate: 30, sample: "/api/maps" },
	// No sample: an empty database knows no map, so every name answers 404.
	{ path: "/api/maps/:name", revalidate: 30 },
	{
		path: "/api/market/listings",
		revalidate: 30,
		sample: "/api/market/listings",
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
		path: "/api/stats/leaderboards/countries",
		revalidate: 60,
		sample: "/api/stats/leaderboards/countries",
	},
	{
		path: "/api/stats/leaderboards/dodgeball",
		revalidate: 60,
		sample: "/api/stats/leaderboards/dodgeball",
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
];

const PARAM_SEGMENT = /^:/u;

/** The registry entry for `path` (query string ignored), if any. */
export function findPublicRead(path: string): PublicRead | undefined {
	const segments = (path.split("?")[0] ?? "").split("/");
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
