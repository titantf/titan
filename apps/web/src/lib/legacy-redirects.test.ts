/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { EXTERNAL_REDIRECTS, LEGACY_REDIRECTS } from "./legacy-redirects";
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
const SPACE = /\+|%20|\s/;
/** An open-ended last part (`/bank/:path*`), which may stand for nothing. */
const REST = /\/:\w+\*$/;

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
	"/servers/parties":
		"parties are on the Play page (#2202); servers/[slug] would 404 on it",
	"/market/posts/mine":
		"Yours is a list of the Outpost; market/posts/[id] would 404 on it",
	"/events/advent": "Advent is its own page; events/[id] would 404 on it",
	"/events/secret-santa":
		"Secret Santa is its own page; events/[id] would 404 on it",
	"/docs/community/factions": "the page was removed; docs/[...slug] 404s on it",
	"/docs/developer/commands/minigames":
		"the page was removed; docs/[...slug] 404s on it",
	"/docs/developer/commands/team-missions":
		"the page was removed; docs/[...slug] 404s on it",
	"/docs/developer/config/team-missions":
		"the page was removed; docs/[...slug] 404s on it",
	"/patches/new": "no patch note has this number (#1962)",
	"/admin/servers/news":
		"written with the updates (#1962); admin/servers/[server] would 404 on it",
	"/updates/announcements":
		"one list of updates (#1962); updates/[slug] would 404 on it",
	"/updates/news":
		"one list of updates (#1962); updates/[slug] would 404 on it",
	"/updates/patches":
		"one list of updates (#1962); updates/[slug] would 404 on it",
	"/updates/promos":
		"one list of updates (#1962); updates/[slug] would 404 on it",
	"/updates/blog":
		"one list of updates (#1962); updates/[slug] would 404 on it",
	"/updates/events":
		"one list of updates (#1962); updates/[slug] would 404 on it",
	"/collection/pets":
		"the pet book is the Petdex (#3608); collection/[user] would 404 on it",
	"/inventory/breeding":
		"a tab of the Petdex (#3608); inventory/[user] would 404 on it",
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
			const page = sample(destination.replace(REST, ""));
			expect(served(page), destination).toBe(true);
		}
	});

	test("the old feed of patch notes leads to today's updates", () => {
		const to = new Map(
			LEGACY_REDIRECTS.map(([source, destination]) => [source, destination])
		);
		expect(to.get("/rss_patches")).toBe("/updates/rss.xml");
		expect(to.get("/rss_patches.php")).toBe("/updates/rss.xml");
	});

	test("a redirect to a docs page leads to one that exists", () => {
		const pages = docsPages();
		for (const [source, destination] of LEGACY_REDIRECTS) {
			const [page = "", anchor] = destination.split("#");
			if (page === "/docs" || page.startsWith("/docs/")) {
				expect(pages.has(page), source).toBe(true);
				// An anchor must be a heading of that page.
				expect(!anchor || pages.get(page)?.has(anchor), source).toBe(true);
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

	test("the Christmas addresses lead straight to their page (#1892)", () => {
		const first = (path: string) =>
			LEGACY_REDIRECTS.find(([source]) =>
				sourcePattern(source).test(path)
			)?.[1];
		expect(first("/christmas")).toBe("/events/seasonal");
		expect(first("/event/secret-santa")).toBe("/secret-santa");
		expect(first("/events/secret-santa")).toBe("/secret-santa");
		expect(first("/event/advent")).toBe("/advent");
		expect(first("/events/advent")).toBe("/advent");
		expect(first("/event/12")).toBe("/events/:id");
	});

	test("the MvM records are at /missions, in one hop (#4160)", () => {
		expect(new Map(LEGACY_REDIRECTS).get("/leaderboards/missions/:path*")).toBe(
			"/missions/:path*"
		);
		for (const page of ["", "/runs", "/mvm_decoy", "/run/12"]) {
			expect(redirected(`/leaderboards/missions${page}`), page).toBe(true);
			expect(served(`/leaderboards/missions${page}`), page).toBe(false);
			expect(served(`/missions${page}`), page).toBe(true);
			expect(redirected(`/missions${page}`), page).toBe(false);
		}
	});

	test("the usual words for signing in lead to the sign-in page (#2230)", () => {
		const map = new Map(LEGACY_REDIRECTS);
		for (const typed of [
			"signin",
			"sign-in",
			"signup",
			"sign-up",
			"register",
		]) {
			expect(map.get(`/${typed}`), typed).toBe("/login");
		}
		expect(map.get("/faq")).toBe("/docs/help");
	});

	test("the retired DLC short links go to the downloads page", () => {
		const map = new Map(LEGACY_REDIRECTS);
		expect(map.get("/dlc")).toBe("/downloads");
		expect(map.get("/ucp")).toBe("/downloads");
		const external = new Map(EXTERNAL_REDIRECTS);
		expect(external.has("/dlc")).toBe(false);
		expect(external.has("/ucp")).toBe(false);
	});

	test("the launcher's short link goes to the downloads page", () => {
		expect(new Map(LEGACY_REDIRECTS).get("/launcher")).toBe("/downloads");
		expect(served("/launcher")).toBe(false);
	});

	test("the Gems exchange pages lead to the same pages of the Bank", () => {
		// #1335: the game's menus and old notifications still open /gems.
		const map = new Map(LEGACY_REDIRECTS);
		expect(map.get("/gems/:path*")).toBe("/bank/:path*");
		expect(map.get("/exchange")).toBe("/bank");
		for (const page of ["", "/history"]) {
			expect(redirected(`/gems${page}`), page).toBe(true);
			expect(served(`/gems${page}`), page).toBe(false);
			expect(served(`/bank${page}`), page).toBe(true);
			// One hop: the Bank is no redirect of its own.
			expect(redirected(`/bank${page}`), page).toBe(false);
		}
	});

	test("what left the Bank has its new address in one hop", () => {
		// #1734: first match wins, so the old /gems address is one hop too.
		const sources = LEGACY_REDIRECTS.map(([source]) => source);
		const map = new Map(LEGACY_REDIRECTS);
		for (const [old, now] of [
			["/bank/exp-packs", "/supply/stock"],
			["/gems/exp-packs", "/supply/stock"],
			["/bank/tickets", "/inventory/tickets"],
			["/gems/tickets", "/inventory/tickets"],
		] as const) {
			expect(map.get(old), old).toBe(now);
			expect(served(now), now).toBe(true);
			expect(served(old), old).toBe(false);
			expect(sources.indexOf(old)).toBeLessThan(
				sources.indexOf("/gems/:path*")
			);
		}
	});

	test("an old trade or exchange page leads to the same page of today", () => {
		const first = (path: string) =>
			LEGACY_REDIRECTS.find(([source]) =>
				sourcePattern(source).test(path)
			)?.[1];
		for (const [old, now] of [
			["/trade/faq", "/trading/faq"],
			["/trade/history", "/trading/history"],
			["/trade/sent", "/trading/sent"],
			["/trade/url", "/trading/url"],
			["/exchange/history", "/bank/history"],
			["/exchange/withdraw", "/bank/withdraw"],
		] as const) {
			expect(first(old), old).toBe(now);
			expect(served(now), now).toBe(true);
			expect(redirected(now), now).toBe(false);
		}
		// What has no page of its own any more opens the section.
		expect(first("/trade/share")).toBe("/trading");
		expect(first("/exchange/keys")).toBe("/bank");
	});

	test("no destination has a space in its query", () => {
		// Next decodes a destination's query and sends the space as it is, which
		// is no valid address. Such a rule belongs in lib/addresses.
		const spaced = LEGACY_REDIRECTS.filter(([, to]) => SPACE.test(to));
		expect(spaced).toEqual([]);
	});

	test("the old vote addresses lead to the Forum's tab in one hop", () => {
		// #1923: the game's menus and old notifications still open /votes.
		const map = new Map(LEGACY_REDIRECTS);
		expect(map.get("/votes/:path*")).toBe("/forum/votes/:path*");
		for (const page of ["", "/mine", "/new", "/12", "/12/edit"]) {
			expect(redirected(`/votes${page}`), page).toBe(true);
			expect(served(`/votes${page}`), page).toBe(false);
			expect(served(`/forum/votes${page}`), page).toBe(true);
			expect(redirected(`/forum/votes${page}`), page).toBe(false);
		}
		// First match wins: these two would else lead to no page.
		const sources = LEGACY_REDIRECTS.map(([source]) => source);
		for (const [old, now] of [
			["/votes/my", "/forum/votes/mine"],
			["/votes/edit/:id", "/forum/votes/:id"],
		] as const) {
			expect(map.get(old), old).toBe(now);
			expect(sources.indexOf(old)).toBeLessThan(
				sources.indexOf("/votes/:path*")
			);
		}
		expect(map.get("/vote")).toBe("/forum/votes");
		// The votes on weapons are the Workshop's and stay there.
		expect(served("/workshop/balance")).toBe(true);
		expect(redirected("/workshop/balance")).toBe(false);
	});

	test("the chests pages lead to the inventory's Chests view", () => {
		// #1335: chests open in the inventory, there is no Arcade page.
		const map = new Map(LEGACY_REDIRECTS);
		for (const old of ["/arcade/chests", "/chests"]) {
			expect(map.get(old), old).toBe("/inventory?category=Chest");
			expect(served(old), old).toBe(false);
		}
	});

	test("the HUD builder's old address leads to its Studio tab", () => {
		// LEGACY_REDIRECTS are permanent (next.config.ts) and Next keeps the
		// query string (e2e: flows/shell.spec.ts).
		expect(new Map(LEGACY_REDIRECTS).get("/hud")).toBe("/studio/hud");
		expect(served("/studio/hud")).toBe(true);
		expect(served("/hud")).toBe(false);
		// The builder's pictures under /hud/tf2 keep loading.
		expect(redirected("/hud/tf2/timer-progress.webp")).toBe(false);
	});

	test("Studio's old /sfm addresses lead to its tabs in one hop", () => {
		// #1293: the tools moved from /sfm to /studio/<tool>.
		const map = new Map(LEGACY_REDIRECTS);
		expect(map.get("/sfm")).toBe("/studio/film");
		expect(map.get("/sfm/hud")).toBe("/studio/hud");
		expect(map.get("/sfm/missions")).toBe("/studio/missions");
		expect(map.get("/hud")).toBe("/studio/hud");
		// Each tab is a page and no redirect of its own (no chains).
		for (const tab of ["/studio/film", "/studio/hud", "/studio/missions"]) {
			expect(served(tab), tab).toBe(true);
			expect(redirected(tab), tab).toBe(false);
		}
		expect(served("/sfm")).toBe(false);
		expect(served("/sfm/hud")).toBe(false);
		expect(redirected("/sfm/anything/else")).toBe(true);
		expect(served("/studio")).toBe(false);
	});

	test("the external short links leave the site and hide no page", () => {
		for (const [source, destination] of EXTERNAL_REDIRECTS) {
			expect(destination.startsWith("https://"), source).toBe(true);
			// An external short link must not shadow a real page.
			expect(segments.has(firstSegment(source)), source).toBe(false);
		}
	});

	test("the old Universe guide leads to the docs (#1508)", () => {
		// Every old page: legacy-redirects-universe.test.ts.
		expect(new Map(LEGACY_REDIRECTS).get("/universe/:path*")).toBe("/docs");
		expect(redirected("/universe")).toBe(true);
		expect(served("/docs")).toBe(true);
	});

	test("the old Jobs link leads to staff applications", () => {
		const map = new Map(LEGACY_REDIRECTS);
		expect(map.get("/jobs")).toBe("/apply");
		expect(map.get("/careers")).toBe("/apply");
		expect(served("/apply")).toBe(true);
		expect(served("/jobs")).toBe(false);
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
			...sourceFiles(join(WEB, "../../packages/site/src")),
			...sourceFiles(DOCS_CONTENT),
		]) {
			for (const match of readFileSync(file, "utf8").matchAll(TITAN_LINK)) {
				const segment = firstSegment(match[1] ?? "/");
				if (
					segment !== "" &&
					segment !== "api" &&
					!segments.has(segment) &&
					// A file of its own, like the MOTD page the game opens.
					!existsSync(join(WEB, "public", segment)) &&
					!sources.has(segment)
				) {
					dead.push(`${file}: ${match[0]}`);
				}
			}
		}
		expect(dead).toEqual([]);
	});
});
