/// <reference types="bun" />
// Every page of the menus and every row of the settings pages has the day it
// went live, so it gets its "New" mark by itself and loses it by itself
// (titan#2914). These fail when one is added without its date.
import { describe, expect, test } from "bun:test";
import { PLAYER_SETTINGS } from "@hype/contracts/player-settings";

import { EVENTS_NAV } from "@/components/events/events-nav-items";
import { LEADERBOARD_NAV } from "@/components/stats/leaderboard-nav";
import { MAIN_TABS } from "@/config/main-tabs";
import { navGroups } from "@/config/nav";
import { NAV_ENTRIES } from "@/config/nav-places";
import type { NavChild } from "@/config/nav-types";
import { PAGE_DATES } from "@/config/page-dates";
import { DATED_ROWS } from "@/lib/new-badges/setting-rows";
import { settingAnchor, settingsEntries } from "@/lib/settings-index";

import { badgeOfPage, badgeOfRow } from "./registry";
import { newIn } from "./trail";

const SPACES = /\s+/;
const words = (text: string) => new Set(text.trim().split(SPACES));

/**
 * The pages from before 17 December 2026, when dates began, and those that
 * only moved since. Closed: a new page never goes here, it gets its date in
 * config/page-dates.ts.
 */
const PAGES_FROM_BEFORE = words(`
	/ /activity /advent /apply /apply/admin /apply/card-designer /apply/hero
	/apply/moderator /arcade/breakthesafe /arcade/climb /arcade/coinflips
	/arcade/fortune /arcade/giveaways /arcade/jackpot /arcade/lottery /bank
	/bank/history /bank/history/items /bank/withdraw /battlepass /billing /brand
	/calendar /cart /chat /chemistry /collection /commands /contracts
	/contracts/campaign /contracts/daily /dailies /docs /docs/help /downloads
	/drops /emotes
	/events /events/my /events/new /events/participated /events/past /formatting
	/forum /forum/votes /forum/votes/mine /gifts /history /inventory
	/inventory/cards /inventory/quick-delete /inventory/quick-favourite
	/inventory/quicksell /inventory/search /inventory/speed-favourite
	/inventory/tickets /leaderboards /leaderboards/activity /leaderboards/arcade
	/leaderboards/bounties /leaderboards/countries /leaderboards/dodgeball
	/leaderboards/seasons /loadout /maps /market /market/mine /market/orders
	/notifications /orders /outpost /outpost/bookmarks /outpost/mine
	/outpost/new /plus /plus/perks /plus/plan /privacy /profiles /promotions
	/raids /referrals /return-of-the-legends /rules /search /secret-santa
	/servers /servers/sponsored /servers/sponsored/billing
	/servers/sponsored/order /servers/sponsored/servers /settings
	/settings/connections /settings/customization /settings/data /settings/game
	/settings/general /settings/privacy /settings/sessions /shop /sponsorship
	/stats /studio/hud /supply /supply/exclusives /supply/my-orders
	/supply/stock /support /support/report /support/report/bug
	/support/report/player /terms /tickets /titan-2 /titles /titles/weekly
	/trading /trading/faq /trading/history /trading/new /trading/sent
	/trading/url /updates /weare /workshop /workshop/collections
	/workshop/collections/mine /workshop/contracts /workshop/designer
	/workshop/favourites /workshop/favourites/collections /workshop/mine
	/worldmap
`);

/** In the menus behind a switch that is still off. On: they get their date. */
const NOT_LIVE_YET = words("/arcade/mine /trading/live");

/** The settings rows from before dates began. Closed, like the pages. */
const ROWS_FROM_BEFORE = new Set([
	"general: Username",
	"general: Email",
	"general: Status",
	"general: Biography",
	"general: User ID",
	"general: Profile URL",
	"general: Profile banner",
	"general: Address",
	"general: Account activity",
	"general: Recaps",
	"general: News",
	"general: Your birthday",
	"general: On the day",
	"general: Name",
	"general: SteamID",
	"general: SteamID3",
	"general: SteamID64",
	"privacy: Steam trade URL",
	"privacy: Titan trade URL",
	"privacy: Let anyone send me gifts",
	"privacy: Sessions",
	"customization: Menu",
	"sessions: Sessions",
	"connections: Connections",
	"data: Export my data",
	"data: Delete my account",
]);

const deep = (pages: readonly NavChild[] = []): string[] =>
	pages.flatMap((page) => [page.href, ...deep(page.pages)]);

/** Every page a menu or a tab leads to. Staff pages have no marks. */
const PAGES = new Set(
	[
		...navGroups.flatMap(({ items }) => items),
		...NAV_ENTRIES.values(),
		...MAIN_TABS,
	]
		.filter(({ external }) => !external)
		.flatMap(({ children, href }) => [href as string, ...deep(children)])
		.concat(
			[...LEADERBOARD_NAV, ...EVENTS_NAV].map(({ href }) => href as string)
		)
		.filter((href) => !(href === "/admin" || href.startsWith("/admin/")))
);

describe("the day a page went live", () => {
	test("every page of the menus has one: add a new page to config/page-dates.ts", () => {
		const missing = [...PAGES].filter(
			(href) =>
				!(
					badgeOfPage(href) ||
					PAGES_FROM_BEFORE.has(href) ||
					NOT_LIVE_YET.has(href)
				)
		);
		expect(missing).toEqual([]);
	});

	test("every date is of a page a menu leads to, and each page has one", () => {
		const dated = Object.values(PAGE_DATES).flat() as string[];
		expect(dated.filter((href) => !PAGES.has(href))).toEqual([]);
		expect(new Set(dated).size).toBe(dated.length);
		expect(dated.filter((href) => PAGES_FROM_BEFORE.has(href))).toEqual([]);
	});
});

describe("the day a settings row went live", () => {
	const shared = new Set(PLAYER_SETTINGS.map(({ key }) => settingAnchor(key)));

	test("every row a page draws itself has one: add a new one to setting-rows.ts", () => {
		const missing = settingsEntries()
			.filter(({ anchor, card }) => {
				const target = anchor ?? card;
				return !(target && (shared.has(target) || badgeOfRow(target)));
			})
			.map(({ label, tab }) => `${tab}: ${label}`)
			.filter((row) => !ROWS_FROM_BEFORE.has(row));
		expect(missing).toEqual([]);
	});

	test("the marks on the way lead to the tab that shows the row", () => {
		const tabs = new Map(
			settingsEntries().map(({ anchor, card, tab }) => [
				anchor ?? card,
				`/settings/${tab}`,
			])
		);
		const rows = DATED_ROWS.filter(({ anchor }) => tabs.has(anchor));
		expect(rows.length).toBeGreaterThan(0);
		expect(rows.map(({ anchor, at }) => [anchor, at])).toEqual(
			rows.map(({ anchor }) => [anchor, tabs.get(anchor)])
		);
	});

	test("a row the shared list does not have can be found by the search", () => {
		const found = new Set(
			settingsEntries().map(({ anchor, card }) => anchor ?? card)
		);
		const lost = DATED_ROWS.map(({ anchor }) => anchor).filter(
			(anchor) => !(shared.has(anchor) || found.has(anchor))
		);
		expect(lost).toEqual([]);
	});
});

describe("the way to something new", () => {
	const idOfPage = (href: string) => badgeOfPage(href) ?? "";
	const account = {
		href: "/settings/general",
		pages: [
			{ href: "/settings/general" },
			{ href: "/settings/privacy" },
			{ href: "/helpers" },
		],
	};
	const row = new Set([badgeOfRow("blocked-players") ?? ""]);

	test("a new setting: the word on its tab and on the submenu it is in", () => {
		expect(newIn({ href: "/settings/privacy" }, row)).toBe("itself");
		expect(newIn({ href: "/settings/general" }, row)).toBeNull();
		expect(newIn(account, row, false)).toBe("itself");
	});

	test("a new page: the word on its row, a dot on the rows above", () => {
		const ids = new Set([idOfPage("/arcade/poker")]);
		const arcade = {
			href: "/arcade",
			pages: [{ href: "/arcade/poker" }, { href: "/arcade/farm" }],
		};
		expect(newIn({ href: "/arcade/poker" }, ids)).toBe("itself");
		expect(newIn(arcade, ids)).toBe("inside");
		expect(newIn({ href: "/arcade/farm" }, ids)).toBeNull();
		expect(newIn({ href: "/bank", pages: [arcade] }, ids)).toBe("inside");
	});

	test("nothing when it was all seen", () => {
		expect(newIn(account, new Set(), false)).toBeNull();
	});
});
