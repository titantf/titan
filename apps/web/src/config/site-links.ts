import { DOCS_URL } from "@/components/core/docs-link";

import { ACCOUNT_MENU_HREFS } from "./account-menu";
import { navGroups } from "./nav";
import type { NavEntry, NavLink } from "./nav-types";

const allEntries = (): NavEntry[] => navGroups.flatMap((group) => group.items);

/** The catalog's entry or child page at `href`, as a plain link. */
export function findNavLink(href: string): NavLink | undefined {
	for (const item of allEntries()) {
		if (item.href === href) {
			return {
				auth: item.auth,
				external: Boolean(item.external),
				flag: item.flag,
				href: item.href,
				minRole: item.minRole,
				signedOut: item.signedOut,
				title: item.title,
			};
		}
	}
	for (const item of allEntries()) {
		const child = (item.children ?? []).find((c) => c.href === href);
		if (child) {
			return {
				auth: child.auth,
				external: false,
				flag: child.flag,
				href: child.href,
				minRole: child.minRole,
				signedOut: child.signedOut,
				title: child.title,
			};
		}
	}
	return undefined;
}

const resolve = (hrefs: readonly string[]): NavLink[] =>
	hrefs.flatMap((href) => {
		const link = findNavLink(href);
		return link ? [link] : [];
	});

/** The site footer's columns: help, news and the rules, by catalog href. */
export const SITE_FOOTER_COLUMNS: {
	hrefs: readonly string[];
	title: string;
}[] = [
	{
		hrefs: ["/help", "/support", "/support/report", "/apply", "/sponsorship"],
		title: "Help",
	},
	{
		// We are Titan and History (the gallery) join this column once their
		// production route lands; no link before then.
		hrefs: [
			"/updates",
			"/return-of-the-legends",
			"/events",
			"/startups",
			"/downloads",
		],
		title: "Titan",
	},
	{
		hrefs: ["/rules", "/terms", "/privacy", "/formatting", DOCS_URL],
		title: "Rules",
	},
];

/** Names that need their menu to make sense ("Privacy" sits under both settings and legal, "Arcade" under the arcade and the leaderboards): name them apart. */
const MENU_TITLES: Record<string, string> = {
	"/apply": "Join the staff",
	"/help": "Help centre",
	"/leaderboards/activity": "Activity ranks",
	"/leaderboards/arcade": "Arcade ranks",
	"/leaderboards/countries": "Country ranks",
	"/leaderboards/dodgeball": "Dodgeball ranks",
	"/leaderboards/seasons": "Season ranks",
	"/privacy": "Privacy policy",
	"/settings/plus": "Titan+",
	"/startups": "Startups hosting",
	"/support": "Contact support",
	"/support/report": "Report a player",
	"/terms": "Terms of service",
};

/**
 * The account menu's submenus (`ACCOUNT_MENU_HREFS` in nav.ts) as links. Each
 * link keeps the catalog's visibility rules: the menu filters them with
 * `isNavVisible`, so held-off sections and signed-in pages stay hidden.
 */
export const accountMenus: {
	id: (typeof ACCOUNT_MENU_HREFS)[number]["id"];
	links: NavLink[];
	title: string;
}[] = ACCOUNT_MENU_HREFS.map((menu) => ({
	id: menu.id,
	links: resolve(menu.hrefs).map((link) =>
		MENU_TITLES[link.href] ? { ...link, title: MENU_TITLES[link.href] } : link
	),
	title: menu.title,
}));

export const siteFooterColumns: { links: NavLink[]; title: string }[] =
	SITE_FOOTER_COLUMNS.map((column) => ({
		links: resolve(column.hrefs),
		title: column.title,
	}));
