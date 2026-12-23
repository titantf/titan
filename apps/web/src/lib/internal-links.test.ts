/// <reference types="bun" />
// No link of ours may lead to a 404: the nav, the footer, the account menus,
// the staff console, every address written out in the web app's code and every
// link of the docs must be a page this app serves or an address it redirects.
// A path that only a dynamic page would match (/blog/plus under blog/[id])
// counts as dead: no such post exists.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { FEATURE_SWITCH_PATHS } from "@hype/contracts/feature-switches";
import { defaultFeatureFlags } from "@hype/contracts/flag-registry";

import { adminNavGroups } from "@/config/admin-nav";
import { internalItems, isNavVisible, navGroups } from "@/config/nav";
import { accountMenus, siteFooterColumns } from "@/config/site-links";
import { sitemapPaths } from "@/config/sitemap-paths";

import { EXTERNAL_REDIRECTS, LEGACY_REDIRECTS } from "./legacy-redirects";
import {
	APP,
	DOCS_CONTENT,
	docsPages,
	servedRoutes,
	sourceFiles,
	sourcePattern,
	WEB,
} from "./testing/app-routes";

/** Tests and made-up data for previews: their addresses open nothing. */
const TEST_FILE = /\.test\.tsx?$|-fixtures\.tsx?$|\bsample-\w+\.tsx?$/;
const OFF_TARGET = /OFF_TARGET = "([^"]+)"/;
/** href="/x", href: "/x", redirect("/x"), push("/x"): whole addresses only. */
const CODE_LINK =
	/(?:\bhref\s*[=:]\s*\{?\s*|\b(?:redirect|permanentRedirect|push|replace)\(\s*)["'`](\/(?!\/)[^"'`$\s]*)["'`]/g;
/** docsUrl("help/x"), docPath="formatting", LAUNCHER_DOCS_PATH = "help/x". */
const DOCS_LINK =
	/(?:docsUrl\(\s*|\bdocPath=|\w*DOCS_PATH\s*=\s*)["']([^"'$]+)["']/g;
/** [text](/x) and href="/x" in MDX. */
const MDX_LINK = /(?:\]\(|\bhref=")(\/(?!\/)[^)"\s]*)/g;
const QUERY = /\?[^#]*/;
const DYNAMIC_ROUTE = /\[\^\/\]\+|\.\*|\.\+/;
/** Served by the API rewrite or from storage, not by a page. */
const NOT_A_PAGE = /^\/(?:api|assets|version\.json)(?:\/|$)/;
/** Fixed names a dynamic page answers itself (help/topics/[topic]). */
const NAMED_VIEWS = new Set(["/help/topics/my", "/help/topics/all"]);

const pages = docsPages();
const staticRoutes = servedRoutes().filter(
	({ route }) => !DYNAMIC_ROUTE.test(route)
);
const redirects = [...LEGACY_REDIRECTS, ...EXTERNAL_REDIRECTS].map(([source]) =>
	sourcePattern(source)
);

/** True when `href` (a path of this site) opens something. */
function resolves(href: string): boolean {
	const [path = "", anchor] = href.replace(QUERY, "").split("#");
	if (path === "/docs" || path.startsWith("/docs/")) {
		const anchors = pages.get(path);
		if (anchors) {
			return !anchor || anchors.has(anchor);
		}
	}
	return (
		NOT_A_PAGE.test(path) ||
		NAMED_VIEWS.has(path) ||
		staticRoutes.some(({ pattern }) => pattern.test(path)) ||
		redirects.some((source) => source.test(path)) ||
		existsSync(join(WEB, "public", path))
	);
}

const dead = (hrefs: Iterable<string>) =>
	[...new Set(hrefs)].filter((href) => href.startsWith("/") && !resolves(href));

const withChildren = (
	items: { children?: { href: string }[]; href: string }[]
): string[] =>
	items.flatMap((item) => [
		item.href,
		...(item.children ?? []).map((child) => child.href),
	]);

/** `file: address` of every dead link `pattern` finds in `files`. */
function deadIn(
	files: string[],
	pattern: RegExp,
	toHref = (link: string) => link
): string[] {
	const found: string[] = [];
	for (const file of files) {
		for (const match of readFileSync(file, "utf8").matchAll(pattern)) {
			const href = toHref(match[1] ?? "");
			if (!resolves(href)) {
				found.push(`${relative(WEB, file)}: ${href}`);
			}
		}
	}
	return found;
}

describe("internal links", () => {
	const code = sourceFiles(join(WEB, "src")).filter(
		(file) => !TEST_FILE.test(file)
	);
	const docs = sourceFiles(DOCS_CONTENT);

	test("the checker tells a page from a dead address", () => {
		expect(resolves("/forum")).toBe(true);
		expect(resolves("/market?tab=mine")).toBe(true);
		expect(resolves("/docs/help/downloads#titan-content")).toBe(true);
		expect(resolves("/lfg")).toBe(true);
		expect(resolves("/blog/plus")).toBe(false);
		expect(resolves("/no-such-page")).toBe(false);
		expect(resolves("/docs/help/no-such-page")).toBe(false);
		expect(resolves("/docs/help/downloads#no-such-part")).toBe(false);
	});

	test("the nav and its sub-pages", () => {
		const hrefs = navGroups.flatMap((group) =>
			withChildren(internalItems(group.items))
		);
		expect(hrefs.length).toBeGreaterThan(20);
		expect(dead(hrefs)).toEqual([]);
	});

	test("the footer and the account menus", () => {
		const hrefs = [...siteFooterColumns, ...accountMenus].flatMap((column) =>
			column.links.map((link) => link.href)
		);
		expect(hrefs.length).toBeGreaterThan(20);
		expect(dead(hrefs)).toEqual([]);
	});

	test("the staff console's nav", () => {
		const hrefs = adminNavGroups.flatMap((group) => withChildren(group.items));
		expect(hrefs.length).toBeGreaterThan(20);
		expect(dead(hrefs)).toEqual([]);
	});

	test("every address written out in the web app's code", () => {
		expect(deadIn(code, CODE_LINK)).toEqual([]);
	});

	test("every docs page the web app links to, with its anchor", () => {
		expect(deadIn(code, DOCS_LINK, (path) => `/docs/${path}`)).toEqual([]);
	});

	test("every link of the docs, with its anchor", () => {
		expect(deadIn(docs, MDX_LINK)).toEqual([]);
	});
});

describe("sections that are switched off", () => {
	const off = defaultFeatureFlags();
	const HELD = [
		...FEATURE_SWITCH_PATHS.factions,
		...FEATURE_SWITCH_PATHS.hud,
		...FEATURE_SWITCH_PATHS.missionTimes,
	];
	const isHeld = (href: string) =>
		HELD.some((path) => href === path || href.startsWith(`${path}/`));

	test("the nav, the footer, the menus and the sitemap leave them out", () => {
		const root = { role: "root" };
		const links = [
			...navGroups.flatMap((group) =>
				group.items.flatMap((item) => [item, ...(item.children ?? [])])
			),
			...[...siteFooterColumns, ...accountMenus].flatMap((c) => c.links),
		];
		expect(links.some((link) => isHeld(link.href))).toBe(true);
		expect(
			links.filter((link) => isHeld(link.href) && isNavVisible(link, root, off))
		).toEqual([]);
		const switches = {
			factions: false,
			hud: false,
			missionTimes: false,
			servers: false,
		};
		expect(sitemapPaths(switches, off).filter(isHeld)).toEqual([]);
	});

	test("the docs do not link to them", () => {
		const links = sourceFiles(DOCS_CONTENT).flatMap((file) =>
			[...readFileSync(file, "utf8").matchAll(MDX_LINK)].map((m) => m[1] ?? "")
		);
		expect(links.length).toBeGreaterThan(20);
		expect(links.filter(isHeld)).toEqual([]);
	});

	test("an old link to one redirects for now, not for good", () => {
		// A permanent redirect is kept by the browser and would still send the
		// visitor away after the switch is on.
		for (const [layout, gate] of [
			["(site)/studio/hud/layout.tsx", "getFeatureSwitches()).hud"],
			[
				"(site)/leaderboards/missions/layout.tsx",
				"getFeatureSwitches()).missionTimes",
			],
		] as const) {
			const source = readFileSync(join(APP, layout), "utf8");
			expect(source).toContain(gate);
			expect(source).toContain("\tredirect(OFF_TARGET)");
			const target = OFF_TARGET.exec(source)?.[1] ?? "";
			expect(resolves(target), layout).toBe(true);
			expect(isHeld(target), layout).toBe(false);
		}
		expect(LEGACY_REDIRECTS.map(([source]) => source).filter(isHeld)).toEqual([
			"/factions",
		]);
	});
});
