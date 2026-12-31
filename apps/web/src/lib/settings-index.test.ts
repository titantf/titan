/// <reference types="bun" />

// The settings search (components/core/settings-search.tsx) finds what the
// settings pages show. These fail when a page renames or drops a row the
// search still offers, when a setting of the shared list cannot be found,
// or when a jump target is no longer on its page.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PLAYER_SETTINGS } from "@hype/contracts/player-settings";

import { gameSections, settingsIn } from "./player-settings";
import {
	entryGroup,
	entryHref,
	LOADOUT_LOOK,
	MENU_SETTINGS_MAX,
	menuSettings,
	PICKED_LOOK,
	rangesOf,
	SETTINGS_TAB_TITLES,
	type SettingsTabId,
	searchSettings,
	settingAnchor,
	settingsEntries,
} from "./settings-index";

const SRC = join(import.meta.dir, "..");
const PAGES = "app/(site)/settings";
/** The email card gives each category row `id={`setting-email-${c.key}`}`. */
const EMAIL_ROW_ID = /id=\{`setting-email-\$\{c\.key\}`\}/;

/** The files each tab is drawn from. */
const FILES: Record<SettingsTabId, string[]> = {
	general: [
		`${PAGES}/general/general-settings.tsx`,
		`${PAGES}/general/email-card.tsx`,
		`${PAGES}/general/birthday-card.tsx`,
		`${PAGES}/general/age-card.tsx`,
		`${PAGES}/general/notifications-card.tsx`,
		`${PAGES}/general/browser-push-row.tsx`,
		`${PAGES}/general/news-card.tsx`,
		`${PAGES}/general/featured-stats-card.tsx`,
		"components/loadout/plus-profile-card.tsx",
		"components/social/profile-form.tsx",
	],
	privacy: [
		`${PAGES}/privacy/privacy-settings.tsx`,
		"components/commerce/exchange/open-gifts-setting.tsx",
		"components/core/steam-trade-url-form.tsx",
	],
	customization: [
		`${PAGES}/customization/customization-settings.tsx`,
		"components/site/navbar-picker.tsx",
	],
	game: [`${PAGES}/game/game-settings.tsx`],
	security: [
		"components/security/two-step/security-settings.tsx",
		"components/security/two-step/passkeys-card.tsx",
		"components/security/two-step/status-card.tsx",
	],
	sessions: [`${PAGES}/sessions/sessions-settings.tsx`],
	connections: [
		`${PAGES}/connections/connections-settings.tsx`,
		`${PAGES}/connections/discord-chat-row.tsx`,
		`${PAGES}/connections/discord-messages-row.tsx`,
		`${PAGES}/connections/connected-apps.tsx`,
		`${PAGES}/connections/your-apps.tsx`,
	],
	data: [`${PAGES}/data/data-settings.tsx`],
};

const sourceOf = (tab: SettingsTabId) =>
	FILES[tab].map((file) => readFileSync(join(SRC, file), "utf8")).join("\n");

const LISTED = new Set(PLAYER_SETTINGS.map(({ key }) => settingAnchor(key)));
const LISTED_LABELS = new Set(PLAYER_SETTINGS.map(({ label }) => label));

describe("settings index", () => {
	test("tabs are named as the settings menu names them", () => {
		const nav = readFileSync(
			join(SRC, "components/core/settings-nav.tsx"),
			"utf8"
		);
		for (const [tab, title] of Object.entries(SETTINGS_TAB_TITLES)) {
			expect(nav).toContain(`href: "/settings/${tab}"`);
			expect(nav).toContain(`title: "${title}"`);
		}
	});

	test("rows a page draws itself are still on that page", () => {
		for (const entry of settingsEntries(true)) {
			if (entry.anchor && LISTED.has(entry.anchor)) {
				continue;
			}
			const source = sourceOf(entry.tab);
			if (!LISTED_LABELS.has(entry.label)) {
				expect(source).toContain(entry.label);
			}
			if (entry.group !== SETTINGS_TAB_TITLES[entry.tab]) {
				expect(source).toContain(entry.group);
			}
			const { anchor } = entry;
			if (anchor?.startsWith("setting-email-")) {
				expect(source).toMatch(EMAIL_ROW_ID);
				expect(source).toContain(`key: "${anchor.slice(14)}"`);
			} else if (anchor) {
				expect(source).toContain(`id="${anchor}"`);
			}
			if (entry.card) {
				expect(source).toContain(`id="${entry.card}"`);
			}
		}
	});

	test("on Customization every result jumps to its own row, not the whole card", () => {
		const whole = settingsEntries()
			.filter(({ anchor, tab }) => tab === "customization" && !anchor)
			.map(({ label }) => label);
		expect(whole).toEqual([]);
		expect(sourceOf("customization")).toContain(
			`id="${settingAnchor("navbar")}"`
		);
	});

	test("every setting a settings page shows can be found", () => {
		const shown = [
			...gameSections().flatMap(({ settings }) => settings),
			...settingsIn("launcher"),
			...settingsIn("look", "site").filter(
				({ key }) => !LOADOUT_LOOK.includes(key)
			),
			...settingsIn("privacy"),
			...settingsIn("trading"),
		];
		const anchors = new Set(settingsEntries().map(({ anchor }) => anchor));
		for (const { key } of shown) {
			if (!PICKED_LOOK.slice(2).includes(key)) {
				expect(anchors.has(settingAnchor(key))).toBe(true);
			}
		}
	});

	test("links go to the tab, and to the row or card on it", () => {
		const volume = settingsEntries().find(
			({ anchor }) => anchor === settingAnchor("volume")
		);
		expect(volume && entryHref(volume)).toBe("/settings/game#setting-volume");
		expect(volume && entryGroup(volume)).toBe("Game · Sounds");
		const sessions = settingsEntries().find(({ tab }) => tab === "sessions");
		expect(sessions && entryHref(sessions)).toBe("/settings/sessions");
		expect(sessions && entryGroup(sessions)).toBe("Sessions");
	});
});

describe("settings search", () => {
	const labels = (query: string) =>
		searchSettings(query).flatMap(({ matches }) =>
			matches.map(({ entry }) => entry.label)
		);

	test("finds by name, any case, every word", () => {
		expect(labels("VOLUME")).toEqual(
			expect.arrayContaining(["Volume", "Radio Volume"])
		);
		expect(labels("radio vol")).toEqual(["Radio Volume"]);
	});

	test("finds by description and by card", () => {
		expect(labels("pure black OLED")).toHaveLength(1);
		const sounds = searchSettings("game sounds");
		expect(sounds.map(({ title }) => title)).toContain("Game · Sounds");
	});

	test("finds what the menu counts as new", () => {
		for (const query of ["what's new", "weapon votes", "contracts"]) {
			expect(labels(query)).toContain("What's new");
		}
	});

	test("finds the Security tab for staff accounts only", () => {
		for (const query of ["two-step", "authenticator", "passkey", "recovery"]) {
			expect(labels(query)).toEqual([]);
			const [group] = searchSettings(query, settingsEntries(true));
			expect(group?.title).toStartWith("Security");
		}
	});

	test("names that match come first in their card", () => {
		const [theme] = searchSettings("menu");
		expect(theme?.title).toBe("Customization · Theme");
		expect(theme?.matches.at(-1)?.label.length).toBe(0);
		expect(theme?.matches[0]?.entry.label).toBe("Menu");
	});

	test("nothing for nothing", () => {
		expect(searchSettings("")).toEqual([]);
		expect(searchSettings("   ")).toEqual([]);
		expect(searchSettings("zzqx")).toEqual([]);
	});

	test("marks every match, merged", () => {
		expect(rangesOf("Radio Volume", ["vol"])).toEqual([[6, 9]]);
		expect(rangesOf("aaa", ["a", "aa"])).toEqual([[0, 3]]);
		expect(rangesOf("Menu beside the page", ["menu", "page"])).toEqual([
			[0, 4],
			[16, 20],
		]);
	});
});

// The site's search (lib/site-results.ts, for the ⌘K menu and /search) lists
// settings from this same index, so it finds what the settings search finds.
describe("site search settings", () => {
	const read = (path: string) => readFileSync(join(SRC, path), "utf8");

	test("both searches read this one index", () => {
		expect(read("components/core/settings-search.tsx")).toContain(
			'from "@/lib/settings-index"'
		);
		const site = read("lib/site-results.ts");
		expect(site).toContain('from "./settings-index"');
		expect(site).toContain("menuSettings(");
	});

	test("lists what the settings search finds, and nothing else", () => {
		for (const query of ["volume", "game sounds", "privacy", "menu", "oled"]) {
			const found = searchSettings(query).flatMap(({ matches }) =>
				matches.map(({ entry }) => entry)
			);
			const listed = menuSettings(query, 1000).map(({ entry }) => entry);
			expect(listed).toHaveLength(found.length);
			expect(new Set(listed)).toEqual(new Set(found));
		}
	});

	test("names that match come first, at most the cap", () => {
		const listed = menuSettings("menu");
		expect(listed[0]?.entry.label).toBe("Menu");
		const firstUnnamed = listed.findIndex(({ label }) => label.length === 0);
		if (firstUnnamed !== -1) {
			expect(
				listed.slice(firstUnnamed).every(({ label }) => label.length === 0)
			).toBe(true);
		}
		expect(menuSettings("e").length).toBe(MENU_SETTINGS_MAX);
	});

	test("nothing for nothing", () => {
		expect(menuSettings("")).toEqual([]);
		expect(menuSettings("zzqx")).toEqual([]);
	});
});
