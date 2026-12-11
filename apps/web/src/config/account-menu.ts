import { DOCS_URL } from "@/components/core/docs-link";

/**
 * Pages that are not a product area: account, help, titan itself and legal.
 * They have no row in the rail. Signed in they are submenus of the account
 * menu (sections of the account sheet on a phone), signed out the same
 * submenus open from "Help and more" at the foot of the rail and the drawer
 * (account-links.tsx, which resolves them through site-links.ts). Each list
 * is catalog hrefs of `navGroups`, so titles and visibility rules stay in one
 * place and the command palette still finds them.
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
			"/settings/plus",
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
			"/tickets",
			"/support/report",
		],
		id: "help",
		title: "Help and support",
	},
	{
		// We are Titan and History (the gallery) join this list once their
		// production route lands; no link before then.
		hrefs: ["/downloads", "/startups", "/sponsorship", "/apply", "/brand"],
		id: "titan",
		title: "More from titan",
	},
	{
		hrefs: ["/rules", "/terms", "/privacy", "/formatting"],
		id: "legal",
		title: "Rules and legal",
	},
];

/**
 * Rows that live in the account menu instead of the rail: the account menu's
 * pages and their section roots (Settings, Support, Rules) plus Admin, which
 * the account menu shows to moderators.
 */
export const ACCOUNT_MENU_ROWS = new Set<string>([
	...ACCOUNT_MENU_HREFS.flatMap((menu) => menu.hrefs),
	"/settings",
	"/admin",
]);
