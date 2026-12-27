import { MessageSquareIcon, MessagesSquareIcon, StoreIcon } from "lucide-react";
import type { Route } from "next";

import { LEADERBOARD_CHILDREN } from "./leaderboard-pages";
import { MARKET_PAGES } from "./market-pages";
import { navGroups } from "./nav-groups";
import type { NavChild, NavItem } from "./nav-types";

/**
 * A page of a tab: its catalog href, or the href and the pages that show
 * under it while one of them is open (`"catalog"`: the catalog entry's own
 * pages, as Events keeps Calendar, Raids and the rest).
 */
type TabPage = string | { href: string; pages: readonly string[] | "catalog" };

/** Stats and the pages that sat under its own tab before #742 was revised. */
const STATS: TabPage = {
	href: "/leaderboards",
	pages: [
		// The same list as the tabs on those pages (#1334).
		...LEADERBOARD_CHILDREN.map((page) => page.href),
		"/titles",
		"/stats",
		"/worldmap",
	],
};

/**
 * The main tabs that sit right under Home and Search in the rail and the
 * phone drawer (titan#742, revised 18 Dec): Community, Chat and Market. Each
 * opens its first page and lists its pages under it while one of them is
 * open. Chat is a main row of its own again (18 Dec); Stats, Maps and
 * Events are pages of Community, and so are We are Titan and Sponsored
 * servers (out of the account menu's "More from Titan" since 18 Dec);
 * Creator sponsorship is in the account menu's Help and support (#1334). A
 * player can move and hide them and their pages like every other row
 * (Customise, config/nav-places.ts).
 */
const MAIN_TAB_PAGES: {
	href: Route;
	icon: NavItem["icon"];
	keywords: string[];
	pages: readonly (NavChild | TabPage)[];
	title: string;
}[] = [
	{
		href: "/forum",
		icon: MessagesSquareIcon,
		keywords: ["forum", "community"],
		pages: [
			STATS,
			"/maps",
			{ href: "/events", pages: "catalog" },
			// Titan history stays in the account menu: not "catalog" here.
			"/weare",
			{ href: "/servers/sponsored", pages: "catalog" },
			// The community votes are a tab of the forum (#1923).
			{ href: "/forum/votes", pages: ["/forum/votes/mine"] },
			"/contests",
			"/tournament",
			"/activity",
			"/updates",
			// The major updates, newest first (#505).
			"/titan-2",
			"/return-of-the-legends",
			"/profiles",
			"/bans",
			"/servers/boosts",
			"/emotes",
		],
		title: "Community",
	},
	{
		href: "/chat",
		icon: MessageSquareIcon,
		keywords: ["chat", "messages", "talk"],
		pages: ["/messages"],
		title: "Chat",
	},
	{
		href: "/market",
		icon: StoreIcon,
		keywords: ["market", "trade posts"],
		// The same list as the tabs on those pages (#1334).
		pages: MARKET_PAGES.map(({ tab: _tab, ...page }) => page),
		title: "Market",
	},
];

/** Names that read better once the page sits under a tab. */
const TAB_TITLES: Record<string, string> = {
	"/activity": "Activity feed",
	"/leaderboards": "Stats",
	"/stats": "Statistics",
	"/titles": "Title races",
};

const CATALOG = navGroups.flatMap((group) => group.items);

/** The catalog page or child page at `href`, as a child of a tab. */
function catalogPage(href: string): NavChild | undefined {
	const pick = (page: NavChild | NavItem): NavChild => ({
		adultOnly: page.adultOnly,
		auth: page.auth,
		flag: page.flag,
		href: page.href,
		icon: page.icon,
		id: page.id,
		keywords: page.keywords,
		longTitle: page.longTitle,
		minRole: page.minRole,
		paletteOnly: "paletteOnly" in page ? page.paletteOnly : undefined,
		shortcut: page.shortcut,
		signedOut: page.signedOut,
		title: TAB_TITLES[page.href] ?? page.title,
	});
	for (const item of CATALOG) {
		if (!item.external && item.href === href) {
			return pick(item);
		}
	}
	for (const item of CATALOG) {
		const child = (item.children ?? []).find((c) => c.href === href);
		if (child) {
			return pick(child);
		}
	}
	return undefined;
}

/** The hrefs that show under a tab's page. */
function pagesOf(page: NavChild | TabPage): readonly string[] {
	if (typeof page === "string" || "title" in page) {
		return [];
	}
	if (page.pages !== "catalog") {
		return page.pages;
	}
	const item = CATALOG.find((i) => !i.external && i.href === page.href);
	return (item?.children ?? []).map((child) => child.href);
}

/** A tab's page as a rail child, with the pages under it. */
function tabChild(page: NavChild | TabPage): NavChild[] {
	if (typeof page !== "string" && "title" in page) {
		return [page];
	}
	const href = typeof page === "string" ? page : page.href;
	const child = catalogPage(href);
	if (!child) {
		return [];
	}
	const pages = pagesOf(page).flatMap((p) => catalogPage(p) ?? []);
	return [pages.length > 0 ? { ...child, pages } : child];
}

/** The main tabs as rail rows, their pages under them. */
export const MAIN_TABS: NavItem[] = MAIN_TAB_PAGES.map((tab) => ({
	children: tab.pages.flatMap(tabChild),
	href: tab.href,
	icon: tab.icon,
	keywords: tab.keywords,
	title: tab.title,
}));

/** Every page a main tab opens or holds, the pages under its pages too. */
export const MAIN_TAB_HREFS = new Set<string>(
	MAIN_TAB_PAGES.flatMap((tab) => [
		tab.href,
		...tab.pages.flatMap((page) => [
			typeof page === "string" ? page : page.href,
			...pagesOf(page),
		]),
	])
);
