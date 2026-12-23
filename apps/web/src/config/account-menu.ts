import { RELEASES_URL } from "@hype/contracts/release-notes";

import { DOCS_URL } from "@/components/core/docs-link";
import { EXTERNAL_LINKS } from "@/lib/legacy-redirects";

/**
 * Every page without a place in the rail (config/nav.ts keeps its rows
 * there, each with its pages under it, and main-tabs.ts the Community and
 * Market tabs with theirs): account, help, titan itself and legal.
 * Signed in they are submenus of the account menu (sections of the account
 * sheet on a phone), signed out the same submenus open from "Explore" at the
 * foot of the rail and the drawer (menu-places.tsx, resolved through
 * site-links.ts). That is where each starts: the player moves any of them
 * (nav-places.ts, #849). Each list is catalog hrefs of `navGroups`, so
 * titles and visibility rules stay in one place and the command palette
 * still finds them.
 */
export const ACCOUNT_MENU_HREFS: {
	hrefs: readonly string[];
	id: "account" | "help" | "titan" | "legal";
	title: string;
}[] = [
	{
		hrefs: [
			"/settings/general",
			"/settings/customization",
			"/settings/game",
			"/settings/privacy",
			"/settings/connections",
			"/settings/sessions",
			"/settings/data",
			"/billing",
			"/referrals",
		],
		id: "account",
		title: "Account and settings",
	},
	{
		hrefs: [
			"/help",
			"/commands",
			DOCS_URL,
			"/support",
			// Creator sponsorship is support for creators (#1334).
			"/sponsorship",
			"/tickets",
			"/support/report",
		],
		id: "help",
		title: "Help and support",
	},
	{
		// We are Titan and Sponsored servers are pages of the Community tab
		// (Creator sponsorship is in Help and support, #1334), the HUD
		// builder a tab of Studio (#742, 18 Dec).
		// Discord and the Steam group came from the menu's foot (#1054).
		hrefs: [
			"/about",
			"/history",
			// The release notes on GitHub (#1421).
			RELEASES_URL,
			EXTERNAL_LINKS.discord,
			EXTERNAL_LINKS.steamGroup,
			"/apply",
			"/brand",
		],
		id: "titan",
		title: "More from Titan",
	},
	{
		hrefs: ["/rules", "/terms", "/privacy", "/formatting"],
		id: "legal",
		title: "Rules and legal",
	},
];

/**
 * Studio has a row of its own in the account menu ("Explore" signed out),
 * out of the rail since #742. It opens the film tab, the
 * first of Studio's tabs (#1293).
 */
export const STUDIO_HREF = "/studio/film";

/**
 * Rows that live in the account menu instead of the rail: the account menu's
 * pages and their section roots (Settings, Support, Rules), Studio, and
 * Admin, which the account menu shows to moderators.
 */
export const ACCOUNT_MENU_ROWS = new Set<string>([
	...ACCOUNT_MENU_HREFS.flatMap((menu) => menu.hrefs),
	"/settings",
	STUDIO_HREF,
	"/admin",
]);
