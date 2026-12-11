/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import {
	EXTERNAL_LINKS,
	EXTERNAL_REDIRECTS,
	LEGACY_REDIRECTS,
} from "./legacy-redirects";
import { LEGACY_DROPPED, LEGACY_SOURCES } from "./legacy-sources";

const WEB = join(import.meta.dir, "../..");
const APP = join(WEB, "src/app");
const DOCS_CONTENT = join(WEB, "../fumadocs/content/docs");

const GROUP = /^\(.+\)$/u;
const SOURCE_FILE = /\.(?:tsx?|mdx?)$/u;
const TITAN_LINK = /https?:\/\/(?:www\.)?titan\.tf(?<path>\/[\w./-]*)?/gu;
const PARAM = /^:(?<name>\w+)(?:\((?<pattern>.+)\))?(?<modifier>[*+])?$/u;
const CATCH_ALL = /^\[\.\.\.\w+\]$/u;
const OPTIONAL_CATCH_ALL = /^\[\[\.\.\.\w+\]\]$/u;
const DYNAMIC = /^\[\w+\]$/u;
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/gu;
const QUERY = /\?.*$/u;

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

const escapeRegex = (text: string) => text.replace(REGEX_SPECIAL, "\\$&");

/** Every page or route handler of the app as a path regex. */
function servedRoutes(
	dir = APP,
	prefix = "",
	out: { pattern: RegExp; route: string }[] = []
): { pattern: RegExp; route: string }[] {
	if (existsSync(join(dir, "page.tsx")) || existsSync(join(dir, "route.ts"))) {
		out.push({ pattern: new RegExp(`^${prefix || "/"}$`, "u"), route: prefix });
	}
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (!statSync(path).isDirectory()) {
			continue;
		}
		let part: string;
		if (GROUP.test(name)) {
			part = "";
		} else if (OPTIONAL_CATCH_ALL.test(name)) {
			part = "(?:/.*)?";
		} else if (CATCH_ALL.test(name)) {
			part = "/.+";
		} else if (DYNAMIC.test(name)) {
			part = "/[^/]+";
		} else {
			part = `/${escapeRegex(name)}`;
		}
		servedRoutes(path, prefix + part, out);
	}
	return out;
}

/** A Next.js redirect `source` as a regex (the forms this file uses). */
function sourcePattern(source: string): RegExp {
	let re = "";
	for (const part of source.split("/").slice(1)) {
		const param = PARAM.exec(part);
		if (!param) {
			re += `/${escapeRegex(part)}`;
		} else if (param[3] === "*") {
			re += "(?:/.*)?";
		} else if (param[3] === "+") {
			re += "/.+";
		} else {
			re += `/(?:${param[2] ?? "[^/]+"})`;
		}
	}
	return new RegExp(`^${re || "/"}$`, "u");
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

function files(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			if (name !== "node_modules") {
				files(path, out);
			}
		} else if (SOURCE_FILE.test(name)) {
			out.push(path);
		}
	}
	return out;
}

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

	test("a redirect does not hide a page unless it says why", () => {
		const hidden = LEGACY_REDIRECTS.map(([source]) => source).filter(
			(source) => served(sample(source)) && !SHADOWS[source]
		);
		expect(hidden).toEqual([]);
	});

	test("the legacy download short links go to the real downloads", () => {
		const map = new Map(EXTERNAL_REDIRECTS);
		expect(map.get("/dlc")).toBe(EXTERNAL_LINKS.content);
		expect(map.get("/ucp")).toBe(EXTERNAL_LINKS.ucp);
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
		for (const file of [...files(join(WEB, "src")), ...files(DOCS_CONTENT)]) {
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
