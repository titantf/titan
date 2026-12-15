import { describe, expect, test } from "bun:test";

import { defaultFeatureFlags } from "@hype/contracts/flag-registry";

import { ACCOUNT_MENU_HREFS, ACCOUNT_MENU_ROWS } from "./account-menu";
import {
	isNavVisible,
	moreNavGroups,
	navGroups,
	PLAY_HREF,
	primaryNav,
} from "./nav";
import { findNavLink } from "./site-links";

// Pages with a place of their own outside the rail and the account menu:
// the logo (Home), the search field, the Play button and Dailies (reached
// from its cards and the command palette).
const OWN_PLACE = new Set(["/", "/search", PLAY_HREF, "/dailies"]);

describe("site navigation", () => {
	test("the rail lists the sections in order after the bell", () => {
		expect(primaryNav.map((item) => item.title)).toEqual([
			"Notifications",
			"Chat",
			"Forum",
			"Guilds",
			"Events",
			"Leaderboards",
			"Maps",
			"Shop",
			"Inventory",
			"Arcade",
			"Workshop",
			"Trade",
			"Titan+",
			"Contracts",
			"Battle Passes",
			"Studio",
			"Downloads",
		]);
		expect(primaryNav.find((item) => item.href === "/sfm")?.newBadge).toBe(
			"studio"
		);
		expect(primaryNav.find((item) => item.href === "/guilds")?.newBadge).toBe(
			"guilds"
		);
	});

	test("Guilds shows in the rail only while the API serves guilds", () => {
		const shown = (guilds: boolean) =>
			primaryNav
				.filter((item) =>
					isNavVisible(item, null, {
						...defaultFeatureFlags(),
						factions: false,
						guilds,
						items: true,
						servers: true,
					})
				)
				.map((item) => item.href);
		expect(shown(false)).not.toContain("/guilds");
		expect(shown(true)).toContain("/guilds");
		// No answer from the API yet counts as off.
		expect(
			primaryNav
				.filter((item) => isNavVisible(item, null))
				.map((item) => item.href)
		).not.toContain("/guilds");
	});

	test("nothing is left for More", () => {
		expect(moreNavGroups).toEqual([]);
	});

	test("every catalog page is reachable from the rail, the account menu or its own place", () => {
		const rail = new Set<string>(primaryNav.map((item) => item.href));
		const unreachable = navGroups
			.flatMap((group) => group.items)
			.filter(
				(item) =>
					!(
						rail.has(item.href) ||
						OWN_PLACE.has(item.href) ||
						ACCOUNT_MENU_ROWS.has(item.href)
					)
			)
			.map((item) => item.href);
		expect(unreachable).toEqual([]);
	});

	test("every account menu row is a catalog page", () => {
		const missing = ACCOUNT_MENU_HREFS.flatMap((menu) => menu.hrefs).filter(
			(href) => !findNavLink(href)
		);
		expect(missing).toEqual([]);
	});

	test("signed out, every moved page that needs no account is in a menu", () => {
		// "Explore" shows every account menu to signed-out visitors; only
		// pages that need an account drop out there.
		const open = ACCOUNT_MENU_HREFS.flatMap((menu) => menu.hrefs)
			.map((href) => findNavLink(href))
			.filter((link) => link && !link.auth && !link.minRole)
			.map((link) => link?.href);
		for (const href of [
			"/updates",
			"/hud",
			"/stats",
			"/worldmap",
			"/market",
			"/help",
			"/rules",
		]) {
			expect(open).toContain(href);
		}
	});

	test("the sections back in the rail are not repeated in the account menu", () => {
		const back = new Set([
			"/forum",
			"/leaderboards",
			"/maps",
			"/shop",
			"/inventory",
			"/arcade",
			"/downloads",
		]);
		const twice = primaryNav
			.filter((item) => back.has(item.href))
			.flatMap((item) => [
				item.href as string,
				...(item.children ?? []).map((child): string => child.href),
			])
			.filter((href) => ACCOUNT_MENU_ROWS.has(href));
		expect(twice).toEqual([]);
	});
});
