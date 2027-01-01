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

import { cleanAddress } from "./clean-addresses";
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
/** Any address of ours with a query, a full one (https://titan.tf/market?y) too. */
const QUERY_LINK =
	/["'`(](?:https:\/\/titan\.tf)?(\/[a-z](?:[\w/-]|\$\{[^}]*\})*)(\?[^"'`\s)]*)/gi;
/** An address, or its end, that says a tab, view, scope or type in its query. */
const PICKS_PAGE = /[^"'`\s(]{0,200}[?&](?:tab|view|scope|type)=[^"'`\s)]*/g;
/** The API's addresses and those of other sites. */
const OTHER_ADDRESS = /\/api\/|^https?:\/\/(?!titan\.tf\/)/;
const PREVIEW = "a design preview with made-up data, for the team only";
/**
 * The files that may write such an address, and why. A page or a tab gets an
 * address of its own (lib/addresses) instead of a line here.
 */
const MAY_PICK: ReadonlyMap<string, string> = new Map([
	["../server/src/services/github/contributors.ts", "GitHub's own API"],
	[
		"../server/src/services/tradebot/exchange-credit.ts",
		"a filter: the reversed ones in the staff list of trade cases",
	],
	["../server/src/testing/workshop-designer.ts", "an API call of the tests"],
	[
		"src/components/apply/staff-application-form.tsx",
		"an API call: whose view of the form staff try",
	],
	[
		"src/components/balance/suggestions/vote-links.ts",
		"a filter: the decided votes about one weapon",
	],
	["src/components/contracts-hub/contracts-hub-preview.tsx", PREVIEW],
	[
		"src/components/inventory/tf2-slot-picker.tsx",
		"a filter: the weapons on the market",
	],
	["src/components/social/news/preview-nav.tsx", PREVIEW],
	[
		"src/lib/legacy-redirects.ts",
		"a filter: the promos in the one list of updates (#1962)",
	],
	["src/config/apply-pages.ts", "staff see the form as somebody else does"],
]);
/** A whole address of ours in a string, also a full one (https://titan.tf/market). */
const WHOLE_ADDRESS =
	/["'`](?:https:\/\/titan\.tf)?(\/[a-z](?:[\w/-]|\$\{[^}]*\})*)(?=["'`?#])/gi;
const MDX_FILE = /\.mdx?$/;
const QUERY_OR_PART = /[?#].*$/;
/** Old addresses that next.config.ts or a page of its own sends on. */
const OLD_PAGES = [
	"/casino",
	"/casino/:path*",
	"/leaderboards/casino",
	"/market/posts",
	"/plus/settings",
	"/settings/plus",
	"/titles/holders",
];
/**
 * `href: "https://..."` in the code that writes notifications. The server drops
 * an address of another site (linkFor), so such a notification opens nothing.
 */
const OTHER_SITE_LINK = /\bhref:\s*["'`]https?:\/\/[^"'`\s]*/g;
const WRITES_NOTICES = /^\.\.\/server\/src\/(?:services|jobs)\//;
/** The redirect tables, and the parts of the API that are not links. */
const NOT_LINKS =
	/^src\/lib\/(?:legacy-|addresses\/)|^\.\.\/server\/src\/(?!services\/|jobs\/)/;
const PHONE_APP = "the phone app knows only this address before #2262";
/** The files that may still name an old address, and why. */
const MAY_BE_OLD: ReadonlyMap<string, string> = new Map([
	["../desktop/src/site/mock-api.ts", "made-up data"],
	["../server/src/services/casino/giveaway-guild.ts", PHONE_APP],
	["../server/src/services/casino/giveaway-return.ts", PHONE_APP],
	["../server/src/services/casino/giveaway.ts", PHONE_APP],
	[
		"../server/src/services/core/notifications.ts",
		`${PHONE_APP}; the help articles moved to the docs`,
	],
	["../server/src/services/social/system-post-describe.ts", PHONE_APP],
	["../../packages/contracts/src/feature-switches.ts", "switched off"],
]);
const FILLED_IN = /\$\{[^}]*\}/g;
const COMMENT_LINE = /^\s*(?:\/\/|\/?\*).*$/gm;
/** Where links to our pages are written, besides the web app. */
const OTHER_CODE = [
	"../server/src",
	"../desktop/src",
	"../fumadocs/content/docs",
	"../../packages/contracts/src",
	"../../packages/site/src",
];
const QUERY = /\?[^#]*/;
/** How `[[...x]]` reads in a route: the page answers its bare address too. */
const OPTIONAL_END = "(?:/.*)?";
const DYNAMIC_ROUTE = /\[\^\/\]\+|\.\*|\.\+/;
/** Served by the API rewrite or from storage, not by a page. */
const NOT_A_PAGE = /^\/(?:api|assets|version\.json)(?:\/|$)/;

const pages = docsPages();
const staticRoutes = servedRoutes().flatMap(({ route }) => {
	const fixed = route.endsWith(OPTIONAL_END)
		? route.slice(0, -OPTIONAL_END.length)
		: route;
	return DYNAMIC_ROUTE.test(fixed) ? [] : [new RegExp(`^${fixed || "/"}$`)];
});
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
		staticRoutes.some((pattern) => pattern.test(path)) ||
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

/** The addresses in `source` that pick a page or a list by their query. */
const picksIn = (source: string): string[] =>
	(source.match(PICKS_PAGE) ?? []).filter((href) => !OTHER_ADDRESS.test(href));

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
	/** Every file that may link to our pages, without its comments. */
	const linking = [
		...code,
		...OTHER_CODE.flatMap((dir) => sourceFiles(join(WEB, dir))),
	]
		.filter((file) => !TEST_FILE.test(file))
		.map((file) => ({
			name: relative(WEB, file).replaceAll("\\", "/"),
			source: readFileSync(file, "utf8").replace(COMMENT_LINE, ""),
		}));

	test("the checker tells a page from a dead address", () => {
		expect(resolves("/forum")).toBe(true);
		expect(resolves("/market/mine")).toBe(true);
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

	test("no address chooses its page or tab in the query (#1637)", () => {
		const old: string[] = [];
		for (const { name, source } of linking) {
			for (const [, path = "", query = ""] of source.matchAll(QUERY_LINK)) {
				const to = cleanAddress(
					path.replace(FILLED_IN, "x"),
					query.replace(FILLED_IN, "x")
				);
				if (to) {
					old.push(`${name}: ${path}${query} is ${to} now`);
				}
			}
		}
		expect(linking.length).toBeGreaterThan(1000);
		expect(old).toEqual([]);
	});

	test("a new page or tab does not start out in the query (#1637)", () => {
		const picks = linking.flatMap(({ name, source }) =>
			picksIn(source).map((href) => ({ href, name }))
		);
		expect(
			picks
				.filter(({ name }) => !MAY_PICK.has(name))
				.map(({ href, name }) => `${name}: ${href}`)
		).toEqual([]);
		// A line of the list that no file needs any more goes.
		const used = new Set(picks.map(({ name }) => name));
		expect([...MAY_PICK.keys()].filter((name) => !used.has(name))).toEqual([]);
	});

	test("no link of ours names an address that only a redirect answers", () => {
		const moved = LEGACY_REDIRECTS.map(([from]) => from);
		const old = [...moved, ...OLD_PAGES].map(sourcePattern);
		const found = linking
			.filter(({ name }) => !NOT_LINKS.test(name))
			.flatMap(({ name, source }) =>
				// In the docs a `/word` is a chat command, so only real links count.
				[...source.matchAll(MDX_FILE.test(name) ? MDX_LINK : WHOLE_ADDRESS)]
					.map(([, href = ""]) =>
						href.replace(FILLED_IN, "x").replace(QUERY_OR_PART, "")
					)
					.filter((path) => old.some((from) => from.test(path)))
					.map((path) => ({ name, path }))
			);
		expect(
			found
				.filter(({ name }) => !MAY_BE_OLD.has(name))
				.map(({ name, path }) => `${name}: ${path}`)
		).toEqual([]);
		// A line of the list that no file needs any more goes.
		const used = new Set(found.map(({ name }) => name));
		expect([...MAY_BE_OLD.keys()].filter((name) => !used.has(name))).toEqual(
			[]
		);
	});

	test("a notification leads to a page of ours, not to another site", () => {
		const writers = linking.filter(({ name }) => WRITES_NOTICES.test(name));
		expect(writers.length).toBeGreaterThan(100);
		expect(
			writers.flatMap(({ name, source }) =>
				(source.match(OTHER_SITE_LINK) ?? []).map((link) => `${name}: ${link}`)
			)
		).toEqual([]);
	});

	test("the guard tells our tabs from filters, the API and other sites", () => {
		for (const href of [
			"/market?q=hat&tab=mine",
			"https://titan.tf/events?view=past",
			"?scope=mine",
			"&type=blog",
		]) {
			expect(picksIn(`<a href="${href}">`)).toEqual([href]);
		}
		for (const href of [
			"/items?q=hat&sort=name",
			"/items?subtype=hat",
			"/api/social/feed?scope=all",
			"https://api.github.com/repos?type=public",
		]) {
			expect(picksIn(`<a href="${href}">`)).toEqual([]);
		}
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
	const HELD = [...FEATURE_SWITCH_PATHS.factions, ...FEATURE_SWITCH_PATHS.hud];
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
			servers: false,
			sleigh: false,
			withdraw: false,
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
