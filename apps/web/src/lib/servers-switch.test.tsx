/// <reference types="bun" />
// The server list while no game server is registered (the API's `servers`
// switch, GET /api/core/flags/switches, is off): the sidebar, the command
// palette and the sitemap leave the server pages out, but /servers itself
// still answers (no 404: the server queue and links from titan.tf open it)
// with the lobby's "no game server is up" panel, so the rail's Play button
// and the phone bar's lightning button always lead there. With the switch
// on, every link is back. The switches read is passed in (switchesFrom), so
// lib/api is not mocked.
import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SidebarProvider } from "@hype/ui/components/sidebar/provider";

import {
	allSwitches,
	renderWithSwitches,
} from "./testing/render-with-switches";
import { switchesAnswer } from "./testing/switches-answer";

const api = switchesAnswer();
const getFeatureSwitches = api.read;

// The rail and the phone bar ask the router where they are; outside a Next
// request there is no router. Other test files keep the real hook. The real
// exports are copied first: next/navigation is CommonJS, and a module mock
// patches its exports object in place.
let pathname: string | null = "/";
const realNavigation = { ...(await import("next/navigation")) };
const realUsePathname = realNavigation.usePathname;
mock.module("next/navigation", () => ({
	...realNavigation,
	usePathname: () => {
		const real = realUsePathname();
		return pathname ?? real;
	},
}));

const { isNavVisible, navGroups, PLAY_HREF } = await import("@/config/nav");
const { defaultFeatureFlags } = await import("@hype/contracts/flag-registry");
const { sitemapPaths } = await import("@/config/sitemap-paths");
const { RailPlay } = await import("@/components/site/rail-play");
const { BottomTabs } = await import("@/components/site/bottom-tabs");
const { StartServerPanel } = await import(
	"@/components/servers/lobby/play-panel"
);

const OFF = allSwitches(false);
const ON = allSwitches(true);
const SERVERS_HREF = /href="\/servers(\/|")/;
const SERVERS_PATH = /^\/servers(\/|$)/;
/** Sponsored servers stay open with the switch off (FEATURE_SWITCH_KEEPS). */
const SPONSORED_PATH = /^\/servers\/sponsored(\/|$)/;
const serverList = (path: string) =>
	SERVERS_PATH.test(path) && !SPONSORED_PATH.test(path);
const APP = join(import.meta.dir, "..", "app");
const SERVERS_DIR = join(APP, "(site)", "servers");

/** Every page file below `dir`. */
const pagesBelow = (dir: string): string[] =>
	readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile() && entry.name === "page.tsx")
		.map((entry) => join(entry.parentPath, entry.name));

/** Every href the sidebar, the drawer and the command palette list. */
const navHrefs = (): string[] =>
	navGroups.flatMap((group) =>
		group.items.flatMap((item) => [
			item.href,
			...(item.children ?? []).map((child) => child.href),
		])
	);

/** The hrefs the sidebar and the palette show with these switches. */
const shownNav = (switches: typeof OFF) =>
	navHrefs().filter((href) =>
		isNavVisible({ href }, null, { ...defaultFeatureFlags(), ...switches })
	);

const railPlay = (switches: typeof OFF | null) =>
	renderWithSwitches(<RailPlay />, switches);

const bottomTabs = (switches: typeof OFF | null) =>
	renderWithSwitches(
		<SidebarProvider>
			<BottomTabs />
		</SidebarProvider>,
		switches
	);

beforeEach(() => {
	api.answer = OFF;
	pathname = "/";
});

afterAll(() => {
	pathname = null;
});

describe("the /servers pages with no game server registered", () => {
	test("no layout or page holds them off with a 404", () => {
		expect(existsSync(join(SERVERS_DIR, "layout.tsx"))).toBe(false);
		expect(existsSync(join(import.meta.dir, "switch-gate.ts"))).toBe(false);
		const pages = pagesBelow(SERVERS_DIR);
		// Play, a server, disconnects, boosts and the
		// eight Sponsored servers pages (landing, order, my servers, one
		// server and its panel, billing, an invoice and its print view).
		expect(pages.length).toBe(12);
		for (const page of pages) {
			const source = readFileSync(page, "utf8");
			expect(source).not.toContain("getFeatureSwitches");
			expect(source).not.toContain("useSectionOpen");
		}
	});

	test("the lobby says no game server is up instead of an empty grid", () => {
		const panel = renderWithSwitches(
			<StartServerPanel favorites={new Map()} rows={[]} signedIn={false} />,
			OFF
		);
		expect(panel).toContain("Start a server");
		expect(panel).toContain("No game server is up right now.");
		expect(panel).toContain("Titan has no game servers listed yet.");
		expect(panel).not.toContain("0/0");
	});
});

describe("servers switch off", () => {
	test("the sidebar and the palette have no server entry", async () => {
		const switches = await getFeatureSwitches();
		const shown = shownNav(switches);
		expect(shown.filter(serverList)).toEqual([]);
		expect(shown).toContain("/downloads");
		expect(navHrefs()).toContain("/servers/boosts");
	});

	test("the sitemap leaves the server pages out", async () => {
		const paths = sitemapPaths(await getFeatureSwitches());
		expect(paths.filter(serverList)).toEqual([]);
		expect(paths).toContain("/maps");
	});

	test("Sponsored servers stay in the nav and the sitemap", async () => {
		const switches = await getFeatureSwitches();
		expect(shownNav(switches)).toContain("/servers/sponsored");
		expect(sitemapPaths(switches)).toContain("/servers/sponsored");
	});

	test("the rail's Play button still leads to the lobby", () => {
		expect(PLAY_HREF).toBe("/servers");
		for (const switches of [OFF, null]) {
			const play = railPlay(switches);
			expect(play).toContain('href="/servers"');
			expect(play).toContain("Play");
		}
	});

	test("the phone bar keeps its lightning button and the room for it", () => {
		for (const switches of [OFF, null]) {
			const bar = bottomTabs(switches);
			expect(bar).toMatch(SERVERS_HREF);
			expect(bar).toContain('aria-label="Servers"');
			expect(bar).toContain("w-19 shrink-0");
			expect(bar).toContain('aria-label="Home"');
		}
	});
});

describe("servers switch on", () => {
	beforeEach(() => {
		api.answer = ON;
	});

	test("the sidebar, the palette and the sitemap list the server pages", async () => {
		const switches = await getFeatureSwitches();
		const shown = shownNav(switches);
		expect(shown).toContain("/servers");
		expect(shown).toContain("/servers/boosts");
		expect(shown).not.toContain("/servers/disconnects");
		expect(sitemapPaths(switches)).toContain("/servers");
	});

	test("the rail's Play button leads to the server list", () => {
		const play = railPlay(ON);
		expect(play).toContain('href="/servers"');
		expect(play).toContain("Play");
	});

	test("the phone bar's lightning button is back, lit on the list", () => {
		pathname = "/servers/boosts";
		const bar = bottomTabs(ON);
		expect(bar).toMatch(SERVERS_HREF);
		expect(bar).toContain('aria-label="Servers"');
		expect(bar).toContain("w-19 shrink-0");
		expect(bar).toContain('aria-current="page"');
	});
});
