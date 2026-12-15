import { DOCS_URL } from "@/components/core/docs-link";

/**
 * Every page without a row of its own in the rail (config/nav.ts keeps Chat,
 * Forum, Events, Leaderboards, Maps, Shop, Inventory, Arcade, Workshop, Trade,
 * Titan+, Contracts, Battle Passes and Studio there, each with its pages
 * under it): account, the rest of the community, stats, the market, help,
 * titan itself and legal. Signed in they are submenus of the account menu
 * (sections of the account sheet on a phone), signed out the same submenus
 * open from "Explore" at the foot of the rail and the drawer
 * (account-links.tsx, which resolves them through site-links.ts). Each list
 * is catalog hrefs of `navGroups`, so titles and visibility rules stay in one
 * place and the command palette still finds them.
 */
export const ACCOUNT_MENU_HREFS: {
	hrefs: readonly string[];
	id: "account" | "community" | "compete" | "shop" | "help" | "titan" | "legal";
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
			"/activity",
			"/updates",
			"/return-of-the-legends",
			"/profiles",
			"/servers/parties",
			"/emotes",
		],
		id: "community",
		title: "Community",
	},
	{
		hrefs: ["/challenges", "/challenges/law-modules", "/stats", "/worldmap"],
		id: "compete",
		title: "Stats and world map",
	},
	{
		hrefs: ["/market", "/drops"],
		id: "shop",
		title: "Market",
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
		hrefs: [
			"/downloads",
			"/hud",
			"/startups",
			"/sponsorship",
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
 * Rows that live in the account menu instead of the rail: the account menu's
 * pages and their section roots (Settings, Support, Rules) plus Admin, which
 * the account menu shows to moderators.
 */
export const ACCOUNT_MENU_ROWS = new Set<string>([
	...ACCOUNT_MENU_HREFS.flatMap((menu) => menu.hrefs),
	"/settings",
	"/admin",
]);
