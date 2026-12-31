import { describe, expect, test } from "bun:test";

import {
	NAV_LAYOUT_ID_PATTERN,
	type NavLayout,
} from "@hype/contracts/nav-layout";
import { arrangePlaces, placeIn } from "@hype/contracts/nav-places";

import { EVENTS_NAV } from "@/components/events/events-nav-items";
import { LEADERBOARD_NAV } from "@/components/stats/leaderboard-nav";

import {
	ACCOUNT_MENU_HREFS,
	ACCOUNT_MENU_ROWS,
	STUDIO_HREF,
} from "./account-menu";
import { MAIN_TAB_HREFS, MAIN_TABS } from "./main-tabs";
import { MARKET_PAGES } from "./market-pages";
import {
	isActivePath,
	isInSection,
	isNavVisible,
	moreNavGroups,
	navGroups,
	PLAY_HREF,
	primaryNav,
} from "./nav";
import { navKeywords } from "./nav-keywords";
import { NAV_ENTRIES, NAV_RULES, submenuOf } from "./nav-places";
import type { NavChild, NavItem } from "./nav-types";
import { PET_PAGES } from "./pet-pages";
import { sectionAt } from "./section-tabs";
import { findNavLink } from "./site-links";

/** A tab's pages and the pages under them (Stats' and Events' own). */
const deep = (children: readonly NavChild[] = []): NavChild[] =>
	children.flatMap((child) => [child, ...deep(child.pages)]);

// Pages with a place of their own outside the rail and the account menu: the
// logo (Home), the search field, the Play button, the bell (Notifications),
// Dailies and Rebirth (reached from their cards and the command palette).
const OWN_PLACE = new Set([
	"/",
	"/search",
	PLAY_HREF,
	"/notifications",
	"/dailies",
	"/rebirth",
]);

describe("site navigation", () => {
	test("Community, Chat and Market come first, then one short list", () => {
		expect(MAIN_TABS.map((tab) => [tab.title, tab.href])).toEqual([
			["Community", "/forum"],
			["Chat", "/chat"],
			["Market", "/market"],
		]);
		expect(primaryNav.map((item) => item.title)).toEqual([
			"Outpost",
			"Guilds",
			"Arcade",
			"Giveaways",
			"Contracts",
			"Battle Passes",
			"Inventory",
			"Petdex",
			"Weapondex",
			"Loadout",
			"Bank",
			"Shop",
			"Titan+",
			"Workshop",
			"Downloads",
		]);
		const market = MAIN_TABS.find((tab) => tab.href === "/market");
		// The sidebar and the tabs on those pages share one list (#1334).
		expect(MARKET_PAGES.map((page) => page.title)).toEqual([
			"Listings",
			"Your orders",
			"Auctions",
			"Bundles",
			"Drops",
			"My market",
		]);
		expect(
			market?.children
				?.filter((c) => !c.paletteOnly)
				.map((c) => [c.title, c.href, c.auth])
		).toEqual(MARKET_PAGES.map((page) => [page.title, page.href, page.auth]));
		// The Gems exchange is the Bank (#1335).
		expect(findNavLink("/gems")).toBeUndefined();
		// An empty trade offer, Daily contracts and the Cart are in the command
		// palette only (#1334).
		const paletteOnly = primaryNav
			.flatMap((item) => deep(item.children))
			.filter((child) => child.paletteOnly)
			.map((child) => child.href);
		expect(paletteOnly).toEqual(["/trading/new", "/contracts/daily", "/cart"]);
	});

	test("the player's own things and the shops each have one place (#1635)", () => {
		const under = (href: string) =>
			primaryNav
				.find((item) => item.href === href)
				?.children?.filter((child) => !child.paletteOnly)
				.map((child): [string, string] => [child.title, child.href]);
		expect(under("/outpost")).toEqual([
			["New trade", "/outpost/new"],
			["Trade offers", "/trading"],
		]);
		expect(under("/inventory")?.at(-1)).toEqual([
			"Reward tickets",
			"/inventory/tickets",
		]);
		expect(under("/bank")).toEqual([
			["Exchange", "/bank/exchange"],
			["Withdraw items", "/bank/withdraw"],
			["Coloured gems", "/bank/coloured-gems"],
			["Orders", "/orders"],
			["Ledger", "/bank/history"],
		]);
		expect(under("/shop")).toEqual([
			["Item Catalog", "/items"],
			["Supply Store", "/supply"],
			["Gifts", "/gifts"],
			["Promotions", "/promotions"],
		]);
	});

	test("the tabs over a page are those of the item that holds it (#1635)", () => {
		for (const [path, section] of [
			["/bank", "Bank"],
			["/bank/exchange", "Bank"],
			["/bank/withdraw", "Bank"],
			["/bank/coloured-gems", "Bank"],
			["/bank/history", "Bank"],
			["/bank/history/items", "Bank"],
			["/orders", "Bank"],
			["/inventory/tickets", "Inventory"],
			["/pets", "Petdex"],
			...PET_PAGES.map(({ href }) => [href, "Petdex"] as const),
			["/items", "Shop"],
			["/supply/stock", "Shop"],
			["/outpost", "Outpost"],
			["/trading", "Outpost"],
			["/market", undefined],
			["/weapons", undefined],
			["/loadout", undefined],
		] as const) {
			expect(sectionAt(path)?.title).toBe(section as string);
		}
	});

	test("a page lights one item: Reward tickets is Inventory's, not the Bank's", () => {
		const lit = (pathname: string) =>
			[...NAV_ENTRIES]
				.filter(([, entry]) => !entry.external)
				.filter(([, entry]) =>
					isInSection(entry as NavItem, pathname, { role: "user" })
				)
				.map(([id]) => id);
		expect(lit("/inventory/tickets")).toEqual(["bank.tickets"]);
		expect(lit("/bank/history")).toEqual(["bank.history"]);
		expect(lit("/bank/exchange")).toEqual(["bank.exchange"]);
		expect(lit("/bank")).toEqual(["bank"]);
		expect(lit("/outpost/new")).toEqual(["outpost.new"]);
		expect(lit("/outpost/42")).toEqual(["outpost"]);
		expect(NAV_RULES.places[placeIn("inventory")]).toContain("bank.tickets");
		expect(NAV_RULES.places[placeIn("bank")]).toEqual([
			"bank.exchange",
			"bank.withdraw",
			"bank.coloured-gems",
			"orders",
			"bank.history",
		]);
	});

	test("Home is lit on the pages of the feed's tabs, and only Home (#1637)", () => {
		for (const path of ["/", "/feed/recent", "/feed/trending"]) {
			expect([path, isActivePath(path, "/")]).toEqual([path, true]);
			const others = [...NAV_ENTRIES.values()].filter(
				(entry) => !entry.external && isInSection(entry, path, null)
			);
			expect(others).toEqual([]);
		}
		for (const path of ["/activity", "/feed", "/feed/recent/1", "/forum"]) {
			expect([path, isActivePath(path, "/")]).toEqual([path, false]);
		}
	});

	test("a saved menu keeps its rows when their addresses change (#1637)", () => {
		// It holds ids, so these stay as they are, whatever the address is.
		const layout: NavLayout = {
			sections: [
				{ hidden: [], id: "main", order: ["market", "market.mine"] },
				{
					hidden: ["market.mysteryboxes"],
					id: placeIn("market"),
					order: ["drops", "market.listings"],
				},
			],
			updatedAt: "2026-12-23T08:00:00.000Z",
			version: 1,
		};
		const places = arrangePlaces(layout, NAV_RULES);
		expect(places).toMatchObject({
			[placeIn("market")]: {
				all: expect.not.arrayContaining(["market.mine"]),
				hidden: ["market.mysteryboxes"],
			},
			main: { shown: expect.arrayContaining(["market.mine"]) },
		});
		expect(
			["market.mine", "market.listings", "market.mysteryboxes"].map(
				(id): string | undefined => NAV_ENTRIES.get(id)?.href
			)
		).toEqual(["/market/mine", "/market", "/market/bundles"]);
		// A row named after an address with a query could not be saved at all.
		expect(
			[...NAV_ENTRIES.keys()].filter((id) => !NAV_LAYOUT_ID_PATTERN.test(id))
		).toEqual([]);
	});

	test("Help opens the docs and keeps its place in saved menus (#841)", () => {
		expect(NAV_ENTRIES.get("help")?.href).toBe("/docs/help");
	});

	test("Daily is not in the sidebar, not even in a menu a player arranged (#1334)", () => {
		const daily = "contracts.daily";
		expect(NAV_ENTRIES.has(daily)).toBe(false);
		const updatedAt = "2026-12-23T08:00:00.000Z";
		// As it came, as a main item with a page under it, and inside Contracts.
		const layouts: (NavLayout | null)[] = [
			null,
			{
				sections: [
					{ hidden: [], id: "main", order: [daily, "contracts"] },
					{ hidden: [], id: placeIn(daily), order: ["contracts.team"] },
				],
				updatedAt,
				version: 1,
			},
			{
				sections: [
					{
						hidden: [],
						id: placeIn("contracts"),
						order: [daily, "contracts.team"],
					},
				],
				updatedAt,
				version: 1,
			},
		];
		for (const layout of layouts) {
			const places = arrangePlaces(layout, NAV_RULES);
			const shown = Object.values(places).flatMap((place) => place.shown);
			expect(shown).not.toContain(daily);
			// What was under it is back in its own place.
			expect(places[placeIn("contracts")]?.shown).toContain("contracts.team");
		}
		// The search still finds it, and its page lights Contracts.
		expect(findNavLink("/contracts/daily")?.title).toBe("Daily");
		const contracts = primaryNav.find((item) => item.href === "/contracts");
		expect(contracts && isInSection(contracts, "/contracts/daily", null)).toBe(
			true
		);
	});

	test("every item has an icon, and no two in one list the same (#849)", () => {
		for (const [place, ids] of Object.entries(NAV_RULES.places)) {
			const icons = ids.map(
				(id) => NAV_ENTRIES.get(id)?.icon ?? submenuOf(id)?.icon
			);
			expect(icons).not.toContain(undefined);
			expect([place, new Set(icons).size]).toEqual([place, ids.length]);
		}
	});

	test("Giveaways is one row of its own, not a page of Arcade (#1523)", () => {
		const listed = navGroups
			.flatMap((group) => group.items)
			.flatMap((item) => [
				item.href as string,
				...deep(item.children).map((child): string => child.href),
			])
			.filter((href) => href === "/arcade/giveaways");
		expect(listed).toEqual(["/arcade/giveaways"]);
		// Its address is below /arcade, but only one of the two rows lights up.
		const lit = (pathname: string) =>
			[...MAIN_TABS, ...primaryNav]
				.filter((item) => isInSection(item, pathname, null))
				.map((item) => item.title);
		expect(lit("/arcade/giveaways")).toEqual(["Giveaways"]);
		expect(lit("/arcade/giveaways/abc123")).toEqual(["Giveaways"]);
		expect(lit("/arcade")).toEqual(["Arcade"]);
		expect(lit("/arcade/lottery/history")).toEqual(["Arcade"]);
	});

	test("Guilds shows in the rail before any switch has answered", () => {
		expect(
			primaryNav
				.filter((item) => isNavVisible(item, null))
				.map((item) => item.href)
		).toContain("/guilds");
	});

	test("Stats, Maps, Events and Titan's own pages sit under Community, Studio in the account menu", () => {
		const community = MAIN_TABS.find((tab) => tab.href === "/forum");
		expect(
			(community?.children ?? []).slice(0, 5).map((c) => [c.title, c.href])
		).toEqual([
			["Stats", "/leaderboards"],
			["Maps", "/maps"],
			["Events", "/events"],
			["We are Titan", "/weare"],
			["Sponsored servers", "/servers/sponsored"],
		]);
		// Creator sponsorship is in the account menu's Help and support (#1334).
		expect(MAIN_TAB_HREFS.has("/sponsorship")).toBe(false);
		const help = ACCOUNT_MENU_HREFS.find((menu) => menu.id === "help");
		expect(help?.hrefs).toContain("/sponsorship");
		const stats = community?.children?.[0];
		expect(stats?.pages?.map((page) => page.href)).toContain("/worldmap");
		expect(ACCOUNT_MENU_ROWS.has(STUDIO_HREF)).toBe(true);
		// Chat is a main tab of its own, not a page of Community (#742).
		expect(community?.children?.map((c) => c.href)).not.toContain("/chat");
		// TITAN 2.0 sits next to the last major update (#505).
		const updates = (community?.children ?? []).map((c) => c.href);
		expect(updates.indexOf("/titan-2")).toBe(
			updates.indexOf("/return-of-the-legends") - 1
		);
		const titan2 = community?.children?.find((c) => c.href === "/titan-2");
		expect(titan2?.title).toBe("TITAN 2.0");
		for (const href of ["/leaderboards", "/chat", "/maps", "/events"]) {
			expect(primaryNav.map((item) => item.href as string)).not.toContain(href);
		}
	});

	test("the sidebar lists the boards and the events pages as their tabs do (#1334)", () => {
		const community = MAIN_TABS.find((tab) => tab.href === "/forum");
		const under = (href: string) =>
			(community?.children?.find((c) => c.href === href)?.pages ?? []).map(
				(page): [string, string] => [page.title, page.href]
			);
		// Guilds has a row of its own, and the pet boards are the Petdex's.
		const boards = LEADERBOARD_NAV.filter(
			({ href }) => href !== "/guilds" && !href.startsWith("/pets/")
		).map((tab) => [tab.title, tab.href]);
		expect(boards.slice(0, 2)).toEqual([
			["Seasons", "/leaderboards/seasons"],
			["Career", "/leaderboards/career"],
		]);
		expect(under("/leaderboards").slice(0, boards.length)).toEqual(
			boards as [string, string][]
		);
		const events = EVENTS_NAV.filter(
			(tab) => tab.href !== "/events" && !tab.staff
		).map((tab): [string, string] => [tab.label, tab.href]);
		expect(under("/events").slice(0, events.length)).toEqual(events);
	});

	test("Advent Calendar and Secret Santa are not under Events, search still finds them (#1334)", () => {
		const community = MAIN_TABS.find((tab) => tab.href === "/forum");
		const events = community?.children?.find((c) => c.href === "/events");
		const shown = (events?.pages ?? [])
			.filter((page) => !page.paletteOnly)
			.map((page) => page.href);
		expect(shown).toContain("/events/seasonal");
		// The command palette lists every child of the catalog.
		const catalog = navGroups
			.flatMap((group) => group.items)
			.find((item) => item.href === "/events");
		for (const href of ["/advent", "/secret-santa"]) {
			expect(shown).not.toContain(href);
			expect(catalog?.children?.some((c) => c.href === href)).toBe(true);
			expect(navKeywords(href)).toContain("christmas");
		}
	});

	test("More from Titan keeps what is left; the HUD builder is a tab of Studio", () => {
		const titan = ACCOUNT_MENU_HREFS.find((menu) => menu.id === "titan");
		expect(titan?.hrefs).toEqual([
			"/about",
			"/history",
			"https://discord.gg/VxPwYfXduh",
			"https://steamcommunity.com/groups/titantf",
			"/apply",
			"/brand",
		]);
		// The landing for signed-in players (#452); signed out, `/` is the landing.
		const about = findNavLink("/about");
		expect([about?.title, about?.auth]).toEqual(["About Titan", true]);
		// The old Universe guide is part of the docs (#1508): no row, no search.
		expect(findNavLink("https://universe.titan.tf")).toBeUndefined();
		// Discord and the Steam group (#1054) are third parties: a new tab.
		for (const [href, title] of [
			["https://discord.gg/VxPwYfXduh", "Discord"],
			["https://steamcommunity.com/groups/titantf", "Steam group"],
		] as const) {
			const link = findNavLink(href);
			expect([link?.title, link?.external]).toEqual([title, true]);
		}
		const studio = navGroups
			.flatMap((group) => group.items)
			.find((item) => item.href === STUDIO_HREF);
		expect(studio?.children?.map((c) => [c.title, c.href, c.flag])).toEqual([
			["HUD builder", "/studio/hud", undefined],
			["Mission Maker", "/studio/missions", undefined],
		]);
		const everywhere = navGroups.flatMap((group) =>
			group.items.map((item) => item.href as string)
		);
		expect(everywhere).not.toContain("/hud");
		expect(MAIN_TAB_HREFS.has("/history")).toBe(false);
	});

	test("nothing is left for More", () => {
		expect(moreNavGroups).toEqual([]);
	});

	test("every page of a main tab is a catalog page", () => {
		const tabs = new Set<string>(MAIN_TABS.map((tab) => tab.href));
		const pages = new Set<string>(
			MAIN_TABS.flatMap((tab) => deep(tab.children).map((c) => c.href))
		);
		const missing = [...MAIN_TAB_HREFS].filter(
			(href) => !(tabs.has(href) || pages.has(href))
		);
		expect(missing).toEqual([]);
	});

	test("every catalog page is reachable from the rail, the account menu or its own place", () => {
		const rail = new Set<string>([
			...primaryNav.map((item) => item.href),
			...MAIN_TAB_HREFS,
		]);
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

	test("signed out, every moved page that needs no account is in a menu or a tab", () => {
		// "Explore" shows every account menu to signed-out visitors, and the
		// main tabs show to everyone; only pages that need an account drop out.
		const open = [
			...ACCOUNT_MENU_HREFS.flatMap((menu) => menu.hrefs),
			...MAIN_TAB_HREFS,
		]
			.map((href) => findNavLink(href))
			.filter((link) => link && !link.auth && !link.minRole)
			.map((link) => link?.href);
		for (const href of [
			"/updates",
			"/weare",
			"/servers/sponsored",
			"/sponsorship",
			"/history",
			"/stats",
			"/worldmap",
			"/market",
			"/docs/help",
			"/rules",
		]) {
			expect(open).toContain(href);
		}
	});

	test("the main tabs and the rail are not repeated in the account menu", () => {
		const back = new Set(["/shop", "/inventory", "/arcade", "/downloads"]);
		const twice = [
			...MAIN_TABS,
			...primaryNav.filter((item) => back.has(item.href)),
		]
			.flatMap((item) => [
				item.href as string,
				...deep(item.children).map((child): string => child.href),
			])
			.filter((href) => ACCOUNT_MENU_ROWS.has(href));
		expect(twice).toEqual([]);
	});
});
