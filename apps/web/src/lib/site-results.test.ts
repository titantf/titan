/// <reference types="bun" />

// #819: what players type and the result that must come first. The words are
// matched against the real menu, so a renamed page that loses its other
// words fails here.
import { describe, expect, test } from "bun:test";
import {
	FEATURE_SWITCH_KEYS,
	type FeatureSwitches,
} from "@hype/contracts/feature-switches";
import {
	defaultFeatureFlags,
	type FeatureFlags,
} from "@hype/contracts/flag-registry";

import { DOCS_URL } from "@/components/core/docs-link";
import type { NavFlags } from "@/config/nav-rules";

import { EXTERNAL_LINKS } from "./external-links";
import { foundGroups, localGroups } from "./site-results";

const allOn = <T extends object>(record: T): T =>
	Object.fromEntries(Object.keys(record).map((key) => [key, true])) as T;
const FLAGS: NavFlags = {
	...allOn<FeatureFlags>(defaultFeatureFlags()),
	...(Object.fromEntries(
		FEATURE_SWITCH_KEYS.map((key) => [key, true])
	) as FeatureSwitches),
	minor: false,
};
const STEAM_ID = "76561190000000000";
const PLAYER = { role: "user", steamId: STEAM_ID };

const firstOf = (words: string) => {
	const [group] = foundGroups(localGroups(words, PLAYER, FLAGS), [], []);
	return group?.items[0]?.href;
};

const FIRST: readonly [words: string, href: string][] = [
	["achievements", `/u/${STEAM_ID}/achievements`],
	["appeal", "/support"],
	["bans", "/bans"],
	["battlepass", "/battlepass"],
	["cash", "/bank"],
	["casino", "/arcade"],
	["changelog", "/updates"],
	["chat", "/chat"],
	["clan", "/guilds"],
	["contract", "/contracts"],
	["cosmetics", "/shop"],
	["discord", EXTERNAL_LINKS.discord],
	["docs", DOCS_URL],
	["download", "/downloads"],
	["drops", "/drops"],
	["events", "/events"],
	["forum", "/forum"],
	["giveaways", "/arcade/giveaways"],
	["guild", "/guilds"],
	["hats", "/shop"],
	["how to trade", "/outpost"],
	["hud", "/studio/hud"],
	["inventory", "/inventory"],
	["inventroy", "/inventory"],
	["jackpot", "/arcade/jackpot"],
	["launcher", "/downloads"],
	["leaderboard", "/leaderboards"],
	["legends", "/return-of-the-legends"],
	["legend hunt", "/return-of-the-legends"],
	["maps", "/maps"],
	["market", "/market"],
	["missions", "/studio/missions"],
	["news", "/updates"],
	["party", "/servers"],
	["plus", "/plus"],
	["profile", "/profiles"],
	["report", "/support/report"],
	["rules", "/rules"],
	["servers", "/servers"],
	["settings", "/settings"],
	["sevrers", "/servers"],
	["stats", "/stats"],
	["store", "/shop"],
	["tickets", "/tickets"],
	["titles", "/titles"],
	["trade", "/outpost"],
	["trade offers", "/trading"],
	["trading", "/outpost"],
	["votes", "/forum/votes"],
	["wallet", "/bank"],
	["where is the market", "/market"],
	["workshop", "/workshop"],
];

describe("the first result", () => {
	for (const [words, href] of FIRST) {
		test(`"${words}" opens ${href.replace(STEAM_ID, "<you>")}`, () => {
			expect(firstOf(words)).toBe(href);
		});
	}
});

describe("groups", () => {
	const keys = (words: string, viewer: typeof PLAYER | null) =>
		localGroups(words, viewer, FLAGS).map(({ key }) => key);

	test("a setting is found by its name and opens its own row", () => {
		const setting = localGroups("menu", PLAYER, FLAGS)
			.find(({ key }) => key === "settings")
			?.items.find(({ title }) => title === "Menu");
		expect(setting?.href).toStartWith("/settings");
		expect(setting?.reveal).toBeDefined();
	});

	test("the name of a settings card beats items named alike", () => {
		const items = {
			items: [{ href: "/items/1", id: "1", score: 69, title: "Main Theme" }],
			key: "items",
			title: "Items",
		};
		// The Theme designer page may come first: a page wins from a setting.
		const groups = foundGroups(
			localGroups("theme", PLAYER, FLAGS),
			[items],
			[]
		).filter(({ key }) => key !== "pages");
		expect(groups[0]?.key).toBe("settings");
		expect(groups[0]?.items[0]?.href).toStartWith("/settings/customization");
	});

	test("signed out: no settings, achievements or pages of your own", () => {
		expect(keys("menu", null)).not.toContain("settings");
		expect(keys("achievements", null)).not.toContain("achievements");
		const hrefs = localGroups("wallet", null, FLAGS).flatMap(({ items }) =>
			items.map(({ href }) => href)
		);
		expect(hrefs).not.toContain("/bank");
	});

	test("a page beats a player named after it", () => {
		const players = {
			items: [{ href: "/u/1", id: "1", score: 85, title: "legends never die" }],
			key: "players",
			title: "Players",
		};
		const found = foundGroups(
			localGroups("legends", PLAYER, FLAGS),
			[players],
			[]
		);
		expect(found[0]?.key).toBe("pages");
		expect(found.map(({ key }) => key)).toContain("players");
	});

	test("nothing typed, nothing listed", () => {
		expect(localGroups("  ", PLAYER, FLAGS)).toEqual([]);
	});
});
