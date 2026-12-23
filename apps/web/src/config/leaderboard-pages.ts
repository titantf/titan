import type { NavChild } from "./nav-types";

export interface LeaderboardPage extends NavChild {
	/** It has no region or country scope: its tab drops the chosen one. */
	plain?: true;
}

/**
 * The leaderboards, in order (#1334): the one list behind the rows under
 * Stats in the sidebar (main-tabs.ts), the command palette and the tabs on
 * every board (leaderboard-nav.ts). Add, rename or move a board here, never
 * in one of them.
 */
export const LEADERBOARD_PAGES: readonly LeaderboardPage[] = [
	{ href: "/leaderboards", title: "Overall" },
	{
		href: "/leaderboards/seasons",
		keywords: ["season", "season xp", "season level"],
		title: "Seasons",
	},
	{ href: "/leaderboards/activity", title: "Activity" },
	{
		href: "/leaderboards/playtime",
		keywords: ["playtime", "hours"],
		plain: true,
		title: "Time played",
	},
	{ href: "/leaderboards/arcade", title: "Arcade" },
	{ href: "/leaderboards/bounties", plain: true, title: "Bounties" },
	{ href: "/leaderboards/countries", plain: true, title: "Countries" },
	{ href: "/leaderboards/dodgeball", title: "Dodgeball League" },
	{
		href: "/leaderboards/missions",
		keywords: ["mvm", "machine attacks", "mission times", "fastest teams"],
		plain: true,
		title: "Mission times",
	},
	{
		href: "/leaderboards/titles",
		keywords: ["titles leaderboard", "most titles"],
		plain: true,
		title: "Most titles",
	},
	{
		href: "/leaderboards/richest",
		keywords: ["credits", "gems", "wealth"],
		plain: true,
		title: "Richest",
	},
	{ href: "/guilds", plain: true, title: "Guilds" },
	// A tab of the Overall page (the old /couples page redirects there).
	{
		href: "/leaderboards?tab=couples",
		keywords: ["couples", "weddings", "marriage"],
		plain: true,
		title: "Couples",
	},
];

/**
 * The boards below `/leaderboards` itself: its children in the page catalog.
 * Guilds has a row of its own in the sidebar.
 */
export const LEADERBOARD_CHILDREN: NavChild[] = LEADERBOARD_PAGES.filter(
	(page) => page.href !== "/leaderboards" && page.href !== "/guilds"
).map(({ plain: _plain, ...page }) => page);
