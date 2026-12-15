/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";

import {
	EXTERNAL_REDIRECTS,
	LEGACY_REDIRECTS,
	MAPS_HOST_REDIRECTS,
} from "./legacy-redirects";
import { LEGACY_DROPPED, LEGACY_SOURCES } from "./legacy-sources";
import {
	APP,
	DOCS_CONTENT,
	docsPages,
	GROUP,
	PARAM,
	servedRoutes,
	sourceFiles,
	sourcePattern,
	WEB,
} from "./testing/app-routes";

const TITAN_LINK = /https?:\/\/(?:www\.)?titan\.tf(\/[\w./-]*)?/g;
const QUERY = /[?#].*$/;

/** Sample values for the `:name` segments of legacy sources. */
const SAMPLE: Record<string, string> = {
	campaign: "summer",
	key: "somename",
	region: "eu",
	url: "somename",
	username: "somename",
};

/**
 * Redirect sources that intentionally take a path a page would serve:
 * Next applies redirects before routes.
 */
const SHADOWS: Record<string, string> = {
	"/workshop/my": "legacy 'my submissions'; workshop/[id] would 404 on it",
	"/servers/random":
		"Random server is a card on the Play page; servers/[slug] would 404 on it",
	"/votes/my": "Yours is a tab of /votes; votes/[id] would 404 on it",
	"/market/posts/mine":
		"Yours is a tab of /market/posts; market/posts/[id] would 404 on it",
	"/docs/community/factions": "the page was removed; docs/[...slug] 404s on it",
};

/** Top-level URL segments the app serves (route groups flattened). */
function topLevelSegments(dir = APP, out = new Set<string>()): Set<string> {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (!statSync(path).isDirectory()) {
			continue;
		}
		if (GROUP.test(name)) {
			topLevelSegments(path, out);
		} else {
			out.add(name);
		}
	}
	return out;
}

/** A concrete URL for a path pattern (`:name` replaced by a sample). */
const sample = (pattern: string) =>
	pattern
		.replace(QUERY, "")
		.split("/")
		.map((part) => {
			const param = PARAM.exec(part);
			return param ? (SAMPLE[param[1] ?? ""] ?? "12") : part;
		})
		.join("/");

const firstSegment = (path: string) => path.split("/")[1] ?? "";

describe("legacy redirects", () => {
	const segments = topLevelSegments();
	const routes = servedRoutes();
	const served = (path: string) =>
		routes.some(({ pattern }) => pattern.test(path));
	const redirects = [...LEGACY_REDIRECTS, ...EXTERNAL_REDIRECTS].map(
		([source]) => sourcePattern(source)
	);
	const redirected = (path: string) => redirects.some((re) => re.test(path));

	test("the route and source matchers see what Next sees", () => {
		expect(served("/forum/thread/12")).toBe(true);
		expect(served("/assets/a/b.png")).toBe(true);
		expect(served("/")).toBe(true);
		expect(served("/forum/threads/12")).toBe(false);
		expect(sourcePattern("/trade/:path*").test("/trade")).toBe(true);
		expect(sourcePattern("/trade/:path*").test("/trade/a/b")).toBe(true);
		expect(sourcePattern("/patch/:n(\\d+)").test("/patch/new")).toBe(false);
		expect(sourcePattern("/rss_forum.php").test("/rss_forumxphp")).toBe(false);
		expect(sample("/p/:url")).toBe("/p/somename");
	});

	test("every in-app destination is a route the app serves", () => {
		for (const [, destination] of LEGACY_REDIRECTS) {
			// /api/* is rewritten to the API server (RSS feeds).
			if (destination.startsWith("/api/")) {
				continue;
			}
			expect(served(sample(destination)), destination).toBe(true);
		}
	});

	test("a redirect to a docs page leads to one that exists", () => {
		const pages = docsPages();
		for (const [source, destination] of LEGACY_REDIRECTS) {
			if (destination.startsWith("/docs/")) {
				expect(pages.has(destination), source).toBe(true);
			}
			expect(pages.has(source), source).toBe(false);
		}
	});

	test("an old patch address takes both kinds of number", () => {
		const patch = sourcePattern(
			LEGACY_REDIRECTS.find(([source]) =>
				source.startsWith("/patch/:number")
			)?.[0] ?? ""
		);
		expect(patch.test("/patch/97")).toBe(true);
		expect(patch.test("/patch/2.1.97")).toBe(true);
		expect(patch.test("/patch/new")).toBe(false);
	});

	test("a redirect does not hide a page unless it says why", () => {
		const hidden = LEGACY_REDIRECTS.map(([source]) => source).filter(
			(source) => served(sample(source)) && !SHADOWS[source]
		);
		expect(hidden).toEqual([]);
	});

	test("the retired DLC short links go to the downloads page", () => {
		const map = new Map(LEGACY_REDIRECTS);
		expect(map.get("/dlc")).toBe("/downloads");
		expect(map.get("/ucp")).toBe("/downloads");
		const external = new Map(EXTERNAL_REDIRECTS);
		expect(external.has("/dlc")).toBe(false);
		expect(external.has("/ucp")).toBe(false);
	});

	test("the external short links leave the site and hide no page", () => {
		for (const [source, destination] of EXTERNAL_REDIRECTS) {
			expect(destination.startsWith("https://"), source).toBe(true);
			// An external short link must not shadow a real page.
			expect(segments.has(firstSegment(source)), source).toBe(false);
		}
	});

	test("the gradient page answers its legacy addresses", () => {
		const map = new Map(LEGACY_REDIRECTS);
		expect(served("/gradient")).toBe(true);
		expect(map.get("/gradient.php")).toBe("/gradient");
		expect(map.get("/gradients")).toBe("/gradient");
		expect(sourcePattern("/gradient.php").test("/gradientxphp")).toBe(false);
		expect(LEGACY_DROPPED["/gradient"]).toBeUndefined();
	});

	test("every legacy pretty URL is served, redirected or dropped with a reason", () => {
		// legacy-sources.ts is the legacy nginx rewrite map. A source that is
		// none of the three is a link that 404s after the cut-over.
		const lost = LEGACY_SOURCES.filter((source) => {
			const path = sample(source);
			return !(redirected(path) || served(path) || LEGACY_DROPPED[source]);
		});
		expect(lost).toEqual([]);
	});

	test("the dropped list is exact", () => {
		expect(new Set(LEGACY_SOURCES).size).toBe(LEGACY_SOURCES.length);
		for (const [source, reason] of Object.entries(LEGACY_DROPPED)) {
			expect(LEGACY_SOURCES, source).toContain(source);
			expect(reason.length, source).toBeGreaterThan(10);
			// A dropped source that hype answers is not dropped.
			const path = sample(source);
			expect(redirected(path) || served(path), source).toBe(false);
		}
	});

	test("titan.tf links in the web app and the docs resolve on the new site", () => {
		const sources = new Set(
			[...LEGACY_REDIRECTS, ...EXTERNAL_REDIRECTS].map(([source]) =>
				firstSegment(source)
			)
		);
		const dead: string[] = [];
		for (const file of [
			...sourceFiles(join(WEB, "src")),
			...sourceFiles(DOCS_CONTENT),
		]) {
			for (const match of readFileSync(file, "utf8").matchAll(TITAN_LINK)) {
				const segment = firstSegment(match[1] ?? "/");
				if (
					segment !== "" &&
					segment !== "api" &&
					!segments.has(segment) &&
					!sources.has(segment)
				) {
					dead.push(`${file}: ${match[0]}`);
				}
			}
		}
		expect(dead).toEqual([]);
	});
});

describe("the old maps site (maps.titan.tf)", () => {
	// Next's own matcher: these sources use forms sourcePattern does not know.
	const target = (path: string): string | undefined => {
		for (const [source, destination] of MAPS_HOST_REDIRECTS) {
			const params = getPathMatch(source, { strict: true })(path);
			if (params) {
				return destination.replace(":map", String(params.map));
			}
		}
	};

	test("an old map address opens that map's page", () => {
		for (const path of [
			"/koth_harvest_final",
			"/koth_harvest_final.bsp",
			"/maps/koth_harvest_final",
			"/map/koth_harvest_final",
			"/download/koth_harvest_final.bsp",
		]) {
			expect(target(path), path).toBe(
				"https://titan.tf/maps/koth_harvest_final"
			);
		}
		expect(target("/tr_walkway_rc2.1")).toBe(
			"https://titan.tf/maps/tr_walkway_rc2.1"
		);
	});

	test("everything else opens the map list", () => {
		for (const path of [
			"/",
			"/about",
			"/index.html",
			"/maps",
			"/search/koth",
			"/api/maps/koth_harvest_final",
		]) {
			expect(target(path), path).toBe("https://titan.tf/maps");
		}
	});
});
