/// <reference types="bun" />
// Guilds, factions and item history while the API's env switches hold them off
// (GET /api/core/flags/switches, read by getFeatureSwitches through
// switchesFrom): the leaderboards' tabs, the nav, the footer and the sitemap
// have no entry to /guilds, /factions or /item, and the tags are plain text.
// The drops feed (/drops) answers whatever the items switch says, so its
// entry stays. With a switch on, the Guilds tab, the entries and the tag
// links are back.
// The read is passed in (switchesFrom, leaderboardTabItems) and nothing here
// imports lib/api, so no module is mocked (a mock of ./api stays for every test
// file that runs after it) and a mock left by an earlier file cannot reach it.
import { beforeEach, describe, expect, test } from "bun:test";
import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import { FEATURE_SWITCHES_PATH } from "@hype/contracts/feature-switches";
import { defaultFeatureFlags } from "@hype/contracts/flag-registry";
import { renderToStaticMarkup } from "react-dom/server";

import { FactionTag } from "@/components/factions/faction-tag";
import { GuildTag } from "@/components/guilds/guild-tag";
import { leaderboardTabItems } from "@/components/stats/leaderboard-nav";
import { isNavVisible, navGroups } from "@/config/nav";
import { SITE_FOOTER_COLUMNS } from "@/config/site-links";
import { sitemapPaths } from "@/config/sitemap-paths";

import { switchesAnswer } from "./testing/switches-answer";

const OFF: FeatureSwitches = {
	factions: false,
	guilds: false,
	items: false,
	servers: false,
};
const ON: FeatureSwitches = {
	factions: true,
	guilds: true,
	items: true,
	servers: true,
};
const SWITCHED = /^\/(?:guilds|factions|item)(?:\/|$)/u;

const api = switchesAnswer();
const { reads } = api;
const readSwitches = api.read;

/** The hrefs of the tabs `LeaderboardTabs` renders with the current answer. */
const tabHrefs = async (): Promise<string[]> =>
	leaderboardTabItems(await readSwitches()).map((item) => item.href);

/** Every href the sidebar, the drawer and the command palette list. */
const navHrefs = (): string[] =>
	navGroups.flatMap((group) =>
		group.items.flatMap((item) => [
			item.href,
			...(item.children ?? []).map((child) => child.href),
		])
	);

/** Whether the sidebar and the palette would show an entry at `href`. */
const navShows = (href: string, switches: FeatureSwitches) =>
	isNavVisible({ href }, null, { ...defaultFeatureFlags(), ...switches });

const guildTag = (link: boolean) =>
	renderToStaticMarkup(
		<GuildTag
			guild={{ color: "#f00", name: "Sappers", tag: "SAP" }}
			link={link}
		/>
	);
const factionTag = (link: boolean) =>
	renderToStaticMarkup(
		<FactionTag
			faction={{ color: "#0f0", name: "Red Team", tag: "RED" }}
			link={link}
		/>
	);

beforeEach(() => {
	reads.length = 0;
	api.answer = OFF;
});

describe("switchesFrom", () => {
	test("reads the public switches endpoint", async () => {
		api.answer = { factions: false, guilds: true, items: false, servers: true };
		expect(await readSwitches()).toEqual({
			factions: false,
			guilds: true,
			items: false,
			servers: true,
		});
		expect(reads).toEqual([FEATURE_SWITCHES_PATH]);
		expect(FEATURE_SWITCHES_PATH).toBe("/api/core/flags/switches");
	});

	test("a failed or malformed answer keeps every feature hidden", async () => {
		api.answer = new Error("API down");
		expect(await readSwitches()).toEqual(OFF);
		api.answer = { factions: "true", guilds: 1, servers: "true" };
		expect(await readSwitches()).toEqual(OFF);
		api.answer = null;
		expect(await readSwitches()).toEqual(OFF);
	});
});

describe("switches off", () => {
	test("the leaderboards have no Guilds tab", async () => {
		const hrefs = await tabHrefs();
		expect(hrefs).not.toContain("/guilds");
		expect(hrefs.filter((href) => SWITCHED.test(href))).toEqual([]);
		expect(hrefs).toContain("/couples");
	});

	test("the nav and the footer have no entry to a switched section", async () => {
		const switches = await readSwitches();
		for (const href of [
			"/guilds",
			"/guilds/SAP",
			"/factions",
			"/factions/RED",
			"/item/12045",
		]) {
			expect(navShows(href, switches)).toBe(false);
		}
		// The drops feed is not switched: its entry stays.
		expect(navShows("/drops", switches)).toBe(true);
		// Before the switches arrive (flags alone), a switched entry stays hidden.
		expect(isNavVisible({ href: "/guilds" }, null)).toBe(false);
		const shown = navHrefs().filter((href) => navShows(href, switches));
		expect(shown.filter((href) => SWITCHED.test(href))).toEqual([]);
		expect(shown).toContain("/leaderboards");
		const footer = SITE_FOOTER_COLUMNS.flatMap((column) => column.hrefs);
		expect(footer.filter((href) => SWITCHED.test(href))).toEqual([]);
	});

	test("the sitemap has no page of a switched section", async () => {
		const paths = sitemapPaths(await readSwitches());
		expect(paths).toContain("/leaderboards");
		expect(paths).toContain("/drops");
		expect(paths.filter((path) => SWITCHED.test(path))).toEqual([]);
	});

	test("the tags are plain text", async () => {
		const switches = await readSwitches();
		const guild = guildTag(switches.guilds);
		const faction = factionTag(switches.factions);
		expect(guild).not.toContain("<a");
		expect(guild).toContain("SAP");
		expect(faction).not.toContain("<a");
		expect(faction).toContain("RED");
	});
});

describe("switches on", () => {
	beforeEach(() => {
		api.answer = ON;
	});

	test("the leaderboards show the Guilds tab again", async () => {
		const hrefs = await tabHrefs();
		expect(hrefs).toContain("/guilds");
		expect(hrefs.at(-2)).toBe("/guilds");
	});

	test("the nav shows entries to the switched sections", async () => {
		const switches = await readSwitches();
		expect(navShows("/guilds", switches)).toBe(true);
		expect(navShows("/factions/RED", switches)).toBe(true);
		expect(navShows("/drops", switches)).toBe(true);
		expect(navHrefs()).toContain("/drops");
		expect(sitemapPaths(switches)).toContain("/drops");
	});

	test("the tags link to their pages", async () => {
		const switches = await readSwitches();
		expect(guildTag(switches.guilds)).toContain('href="/guilds/SAP"');
		expect(factionTag(switches.factions)).toContain('href="/factions/RED"');
	});

	test("one switch does not open the other", async () => {
		api.answer = { factions: false, guilds: true, items: false };
		const switches = await readSwitches();
		expect(await tabHrefs()).toContain("/guilds");
		expect(factionTag(switches.factions)).not.toContain("<a");
		expect(navShows("/guilds", switches)).toBe(true);
		expect(navShows("/factions", switches)).toBe(false);
	});
});
