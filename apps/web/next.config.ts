import { join } from "node:path";

import { varlockNextConfigPlugin } from "@varlock/nextjs-integration/plugin";
import { createMDX } from "fumadocs-mdx/next";
import type { NextConfig } from "next";

import { HSTS_HEADER, SECURITY_HEADERS } from "./src/lib/csp";
import {
	EXTERNAL_REDIRECTS,
	LEGACY_REDIRECTS,
} from "./src/lib/legacy-redirects";
import { CONTRACTS_QUERY_REDIRECTS } from "./src/lib/legacy-redirects-contracts";
import { HELP_SEARCH_REDIRECT } from "./src/lib/legacy-redirects-help";
import { PICTURE_CACHE, PICTURE_SOURCES } from "./src/lib/picture-cache";
import { splitVarlockRule } from "./src/lib/varlock-rules";

const withVarlock = varlockNextConfigPlugin();
// The player docs (src/lib/docs/source.ts) are MDX compiled by fumadocs-mdx.
const withMDX = createMDX();

// Build-time config: varlock has loaded .env / .env.schema into process.env.
const TRAILING_SLASH = /\/$/;
const serverUrl = (process.env.SERVER_URL ?? "http://localhost:3000").replace(
	TRAILING_SLASH,
	""
);
const assetOrigin = process.env.ASSET_ORIGIN?.replace(TRAILING_SLASH, "");
const isProd = process.env.NODE_ENV === "production";
// Container images (apps/web/Dockerfile) build a self-contained server
// (`.next/standalone`, no workspace node_modules); `next start` keeps the
// regular output, so this is opt-in.
const standalone = process.env.NEXT_OUTPUT === "standalone";

const nextConfig: NextConfig = {
	headers() {
		return Promise.resolve([
			{
				headers: isProd ? [...SECURITY_HEADERS, HSTS_HEADER] : SECURITY_HEADERS,
				source: "/:path*",
			},
			// Email fonts load from inside mail clients (another origin).
			{
				headers: [{ key: "Access-Control-Allow-Origin", value: "*" }],
				source: "/fonts/email/:path*",
			},
			// The service worker of browser notifications (#1532): a new version
			// must reach browsers at once.
			{
				headers: [{ key: "Cache-Control", value: "no-cache" }],
				source: "/sw.js",
			},
			// The 3D badge models (titan#450) and the trophies' stills (#1689):
			// versioned folders whose files never change (a new model goes in a new
			// folder), so browsers and Cloudflare keep them for a year.
			...["/badges-3d/:path*", "/trophies-3d/:path*"].map((source) => ({
				headers: [
					{
						key: "Cache-Control",
						value: "public, max-age=31536000, immutable",
					},
				],
				source,
			})),
			// Every other picture of public/: kept a day, then refreshed in the
			// background, instead of a revalidation on every page load and every
			// join.
			...PICTURE_SOURCES.map((source) => ({
				headers: [{ key: "Cache-Control", value: PICTURE_CACHE }],
				source,
			})),
		]);
	},
	...(standalone
		? {
				output: "standalone" as const,
				// Trace workspace packages (@hype/*) from the monorepo root.
				outputFileTracingRoot: join(import.meta.dirname, "../.."),
			}
		: {}),
	images: {
		remotePatterns: [
			{ hostname: "avatars.steamstatic.com", protocol: "https" },
			{ hostname: "avatars.akamai.steamstatic.com", protocol: "https" },
			{ hostname: "avatars.cloudflare.steamstatic.com", protocol: "https" },
			{ hostname: "cdn.discordapp.com", protocol: "https" },
		],
		// Every <Image> is `unoptimized` already. This switches the
		// /_next/image endpoint off, so no client can make the Next process
		// resize and disk-cache images from the hosts above.
		unoptimized: true,
	},
	experimental: {
		// An image build throws its build cache away, so writing one (10 to 15 s)
		// is lost time, unless it was given an earlier one (apps/web/Dockerfile,
		// #991). CI keeps and reuses its own.
		turbopackFileSystemCacheForBuild:
			!standalone || Boolean(process.env.NEXT_BUILD_CACHE),
		// Keep fetch data cache entries (apiGetPublic) in Next's bounded
		// in-memory LRU. On disk it writes one file per distinct query string
		// (shop ?q= and ?page=) and never deletes them. No page uses ISR.
		isrFlushToDisk: false,
		// The /api rewrite's proxy gives up after 30 s by default and answers
		// a plain-text 500 while the API may still commit the mutation. Wait
		// longer than any API request can run (12 s commit budget + retries);
		// browser mutations time out first (MUTATION_TIMEOUT_MS, 20 s) with
		// "may have gone through" handling and the same attempt key.
		proxyTimeout: 60_000,
		// proxy.ts takes `next-url` off a request that needs the full page. Next
		// checks the headers against the `_rsc` hash of the address and answered
		// each of those with a redirect, which its client then repeated 20 times
		// (#2052). The check protects a shared cache that ignores `Vary`; there is
		// none: pages go out as `private, no-store` and Cloudflare keeps none.
		validateRSCRequestHeaders: false,
	},
	poweredByHeader: false,
	redirects() {
		// Legacy titan.tf URLs (bookmarks, Discord announcements, forum posts).
		// Numeric ids of posts/events/votes/workshop items are resolved by the
		// detail pages themselves (src/lib/legacy-links.ts).
		return Promise.resolve([
			// The running build lives at /version.json (GET /api/version);
			// /version without the extension goes there instead of a 404.
			{ destination: "/version.json", permanent: false, source: "/version" },
			// Studio is its tabs (/studio/film, /hud, /missions, #1293); the
			// bare /studio opens the first. Temporary, so /studio stays free
			// for a page of its own.
			{ destination: "/studio/film", permanent: false, source: "/studio" },
			// Trade URLs (trade?partner=<id>&secret=<key>); the query is kept.
			{
				destination: "/trading/new",
				has: [{ key: "partner", type: "query" as const }],
				permanent: true,
				source: "/trade",
			},
			// Old /contracts?kind=... links of the market's kinds (#62).
			...CONTRACTS_QUERY_REDIRECTS.map((redirect) => ({
				...redirect,
				permanent: true,
			})),
			// The old Help Center's search (#841); its pages are below.
			{ ...HELP_SEARCH_REDIRECT, permanent: true },
			...LEGACY_REDIRECTS.map(([source, destination]) => ({
				destination,
				permanent: true,
				source,
			})),
			// Legacy short links to off-site downloads and the Steam group.
			...EXTERNAL_REDIRECTS.map(([source, destination]) => ({
				destination,
				permanent: false,
				source,
			})),
			// Novus MvM was retired on 30 Nov 2026; MvM now lives on renown.tf.
			// Temporary (307), so the old addresses can be reused later.
			...["/novus", "/novus/:path*", "/servers/novus"].map((source) => ({
				destination: "https://renown.tf",
				permanent: false,
				source,
			})),
			// The guilds design preview was retired once the real guild pages
			// took over (Dec 2026).
			{ destination: "/guilds", permanent: true, source: "/guilds-hq-preview" },
			{
				destination: "/guilds",
				permanent: true,
				source: "/guilds-hq-preview/:path*",
			},
			// The Casino became the Arcade (Dec 2026). Old links, notifications
			// and docs keep working.
			{ destination: "/arcade", permanent: true, source: "/casino" },
			{
				destination: "/arcade/:path*",
				permanent: true,
				source: "/casino/:path*",
			},
			{
				destination: "/leaderboards/arcade",
				permanent: true,
				source: "/leaderboards/casino",
			},
		]);
	},
	reactCompiler: true,
	// The Hono API is served from this origin so Better Auth cookies are
	// first-party (SameSite=Lax) and no CORS is needed in the browser.
	// Legacy item art (/assets/*) comes from ASSET_ORIGIN when set; otherwise
	// the /assets route handler serves ASSETS_DIR (dev).
	// /version.json is GET /api/version (the running build) under the site root.
	rewrites() {
		return Promise.resolve({
			afterFiles: [
				{ destination: `${serverUrl}/api/:path*`, source: "/api/:path*" },
			],
			beforeFiles: [
				{ destination: `${serverUrl}/api/version`, source: "/version.json" },
				...(assetOrigin
					? [{ destination: `${assetOrigin}/:path*`, source: "/assets/:path*" }]
					: []),
			],
			fallback: [],
		});
	},
	transpilePackages: ["shiki"],
	typedRoutes: true,
	// CI and the release images build with NEXT_SKIP_TYPECHECK=1: the CI type
	// check (`check-types`, part of the deploy gate) covers the same code, so
	// next build skips its own pass (about a minute, #991).
	typescript: { ignoreBuildErrors: process.env.NEXT_SKIP_TYPECHECK === "1" },
};

type ConfigFn = (
	phase: string,
	defaults: { defaultConfig: NextConfig }
) => Promise<NextConfig>;

const withVarlockConfig = withVarlock(
	withMDX(nextConfig)
) as unknown as ConfigFn;

export default async function webConfig(
	phase: string,
	defaults: { defaultConfig: NextConfig }
): Promise<NextConfig> {
	return splitVarlockRule(
		await withVarlockConfig(phase, defaults),
		join(import.meta.dirname, "varlock-browser-loader.cjs")
	);
}
