/// <reference types="bun" />
// Factions and the HUD builder while the API's switches hold them off
// (GET /api/core/flags/switches, read by getFeatureSwitches through
// switchesFrom): the nav, the footer and the sitemap have no entry to
// /factions or /studio/hud, and the faction tag is plain text. Guilds, item
// history (/item), the drops feed and the MvM records have no switch: their
// entries and the guild tag's link always show. With a switch on, its entries
// and links are back.
// The read is passed in (switchesFrom) and nothing here imports lib/api, so
// no module is mocked (a mock of ./api stays for every test file that runs
// after it) and a mock left by an earlier file cannot reach it.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	FEATURE_SWITCHES_PATH,
	type FeatureSwitches,
} from "@hype/contracts/feature-switches";
import { defaultFeatureFlags } from "@hype/contracts/flag-registry";
import { renderToStaticMarkup } from "react-dom/server";

import { FactionTag } from "@/components/factions/faction-tag";
import { GuildTag } from "@/components/guilds/guild-tag";
import { isNavVisible, navGroups } from "@/config/nav";
import { SITE_FOOTER_COLUMNS } from "@/config/site-links";
import { sitemapPaths } from "@/config/sitemap-paths";

import { switchesAnswer } from "./testing/switches-answer";

const OFF: FeatureSwitches = {
	factions: false,
	hud: false,
	servers: false,
	sleigh: false,
	withdraw: false,
};
const ON: FeatureSwitches = {
	factions: true,
	hud: true,
	servers: true,
	sleigh: true,
	withdraw: true,
};
const SWITCHED =
	/^\/(arcade\/sleigh|bank\/withdraw|factions|studio\/hud)(\/|$)/;
/** Sections with no switch: shown whatever the API answers. */
const ALWAYS = ["/guilds", "/guilds/SAP", "/item/12045", "/drops", "/missions"];

const api = switchesAnswer();
const { reads } = api;
const readSwitches = api.read;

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

const guildTag = () =>
	renderToStaticMarkup(
		<GuildTag guild={{ color: "#f00", name: "Sappers", tag: "SAP" }} link />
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
		api.answer = { factions: false, hud: true, servers: true, withdraw: true };
		expect(await readSwitches()).toEqual({
			factions: false,
			hud: true,
			servers: true,
			sleigh: false,
			withdraw: true,
		});
		expect(reads).toEqual([FEATURE_SWITCHES_PATH]);
		expect(FEATURE_SWITCHES_PATH).toBe("/api/core/flags/switches");
	});

	test("a failed or malformed answer keeps every feature hidden", async () => {
		api.answer = new Error("API down");
		expect(await readSwitches()).toEqual(OFF);
		api.answer = { factions: "true", hud: 1, servers: "true" };
		expect(await readSwitches()).toEqual(OFF);
		api.answer = null;
		expect(await readSwitches()).toEqual(OFF);
	});

	test("old keys the API no longer sends are dropped", async () => {
		api.answer = { ...OFF, guilds: true, items: true };
		expect(await readSwitches()).toEqual(OFF);
	});
});

describe("switches off", () => {
	test("the nav and the footer have no entry to a switched section", async () => {
		const switches = await readSwitches();
		for (const href of [
			"/arcade/sleigh",
			"/bank/withdraw",
			"/factions",
			"/factions/RED",
			"/studio/hud",
		]) {
			expect(navShows(href, switches)).toBe(false);
		}
		for (const href of ALWAYS) {
			expect(navShows(href, switches)).toBe(true);
		}
		// Before the switches arrive (flags alone), a switched entry stays hidden.
		expect(isNavVisible({ href: "/factions" }, null)).toBe(false);
		expect(isNavVisible({ href: "/guilds" }, null)).toBe(true);
		const shown = navHrefs().filter((href) => navShows(href, switches));
		expect(shown.filter((href) => SWITCHED.test(href))).toEqual([]);
		expect(shown).toContain("/leaderboards");
		expect(shown).toContain("/guilds");
		const footer = SITE_FOOTER_COLUMNS.flatMap((column) => column.hrefs);
		expect(footer.filter((href) => SWITCHED.test(href))).toEqual([]);
	});

	test("the sitemap has no page of a switched section", async () => {
		const paths = sitemapPaths(await readSwitches());
		expect(paths).toContain("/leaderboards/career");
		expect(paths).toContain("/drops");
		expect(paths).toContain("/missions");
		// Public, under a menu entry that needs a sign-in (#4524).
		expect(paths).toContain("/blueprints");
		expect(paths).not.toContain("/inventory");
		expect(paths.filter((path) => SWITCHED.test(path))).toEqual([]);
	});

	test("the faction tag is plain text, the guild tag still links", async () => {
		const switches = await readSwitches();
		const faction = factionTag(switches.factions);
		expect(faction).not.toContain("<a");
		expect(faction).toContain("RED");
		expect(guildTag()).toContain('href="/guilds/SAP"');
	});
});

describe("switches on", () => {
	beforeEach(() => {
		api.answer = ON;
	});

	test("the nav shows entries to the switched sections", async () => {
		const switches = await readSwitches();
		expect(navShows("/factions/RED", switches)).toBe(true);
		expect(navShows("/studio/hud", switches)).toBe(true);
		expect(navShows("/drops", switches)).toBe(true);
		expect(navHrefs()).toContain("/studio/hud");
		expect(sitemapPaths(switches)).toContain("/drops");
		// In December the Christmas game is in the menu, the search and the sitemap.
		expect(navShows("/arcade/sleigh", switches)).toBe(true);
		expect(navHrefs()).toContain("/arcade/sleigh");
		expect(sitemapPaths(switches)).toContain("/arcade/sleigh");
	});

	test("the faction tag links to its page", async () => {
		const switches = await readSwitches();
		expect(factionTag(switches.factions)).toContain('href="/factions/RED"');
	});

	test("one switch does not open the other", async () => {
		api.answer = { factions: false, hud: true };
		const switches = await readSwitches();
		expect(factionTag(switches.factions)).not.toContain("<a");
		expect(navShows("/studio/hud", switches)).toBe(true);
		expect(navShows("/factions", switches)).toBe(false);
	});
});
