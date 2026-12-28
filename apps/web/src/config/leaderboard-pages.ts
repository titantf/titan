import {
	ActivityIcon,
	CalendarRangeIcon,
	CastleIcon,
	ClockIcon,
	CrosshairIcon,
	FlagIcon,
	FootprintsIcon,
	Gamepad2Icon,
	GemIcon,
	HeartIcon,
	PawPrintIcon,
	RocketIcon,
	TagsIcon,
	TimerIcon,
	TrophyIcon,
} from "lucide-react";

import type { NavChild } from "./nav-types";

export interface LeaderboardPage extends NavChild {
	/** It has no region or country scope: its tab drops the chosen one. */
	plain?: true;
}

/** The seasons; `/leaderboards` draws the running one (#1459). */
export const SEASONS_HREF = "/leaderboards/seasons";

/** The all-time board (#2051): countries, regions and ranks link to it. */
export const CAREER_HREF = "/leaderboards/career";

/** The MvM missions with their records (#4160). */
const MISSIONS_HREF = "/missions";

/** The Couples board: linked from weddings, profiles and the feed too. */
export const COUPLES_HREF = "/leaderboards/couples";

/** The Deathrun records (#4164), at an address of their own. */
export const DEATHRUN_HREF = "/deathrun";

/**
 * The leaderboards, in order (#1334): the one list behind the rows under
 * Stats in the sidebar (main-tabs.ts), the command palette and the tabs on
 * every board (leaderboard-nav.ts). Add, rename or move a board here, never
 * in one of them. `/leaderboards` itself is no board: it opens the running
 * season, or Career between seasons.
 */
export const LEADERBOARD_PAGES: readonly LeaderboardPage[] = [
	{
		href: SEASONS_HREF,
		icon: CalendarRangeIcon,
		keywords: ["season", "season xp", "season level"],
		title: "Seasons",
	},
	{
		href: CAREER_HREF,
		icon: TrophyIcon,
		keywords: ["overall", "all time", "top players", "total xp"],
		title: "Career",
	},
	{ href: "/leaderboards/activity", icon: ActivityIcon, title: "Activity" },
	{
		href: "/leaderboards/playtime",
		icon: ClockIcon,
		keywords: ["playtime", "hours"],
		plain: true,
		title: "Time played",
	},
	{ href: "/leaderboards/arcade", icon: Gamepad2Icon, title: "Arcade" },
	{
		href: "/leaderboards/bounties",
		icon: CrosshairIcon,
		plain: true,
		title: "Bounties",
	},
	{
		href: "/leaderboards/countries",
		icon: FlagIcon,
		plain: true,
		title: "Countries",
	},
	{
		href: "/leaderboards/dodgeball",
		icon: RocketIcon,
		title: "Dodgeball League",
	},
	{
		href: MISSIONS_HREF,
		icon: TimerIcon,
		// The name in saved menus, from when it was a page of the leaderboards.
		id: "leaderboards.missions",
		keywords: [
			"mvm",
			"mvm records",
			"mvm book",
			"mvm runs",
			"machine attacks",
			"mission times",
			"wave times",
			"record times",
			"fastest teams",
		],
		plain: true,
		title: "MvM missions",
	},
	{
		href: DEATHRUN_HREF,
		icon: FootprintsIcon,
		keywords: ["deathrun", "fastest runners", "run times", "free runs"],
		plain: true,
		title: "Deathrun records",
	},
	{
		href: "/leaderboards/titles",
		icon: TagsIcon,
		keywords: ["titles leaderboard", "most titles"],
		plain: true,
		title: "Most titles",
	},
	{
		href: "/leaderboards/richest",
		icon: GemIcon,
		keywords: ["most credits", "most gems", "wealth"],
		plain: true,
		title: "Richest",
	},
	{
		href: "/pets/leaderboards",
		icon: PawPrintIcon,
		keywords: ["pets leaderboard", "rarest pets", "pet levels"],
		plain: true,
		title: "Pets",
	},
	{ href: "/guilds", icon: CastleIcon, plain: true, title: "Guilds" },
	{
		href: COUPLES_HREF,
		icon: HeartIcon,
		id: "leaderboards.couples",
		keywords: ["couples", "weddings", "marriage"],
		plain: true,
		title: "Couples",
	},
];

/** Boards with an address of their own. */
const OWN_ADDRESS: readonly string[] = [DEATHRUN_HREF, MISSIONS_HREF];

/**
 * The boards below `/leaderboards` itself, the MvM missions and the Deathrun
 * records: its children in the page catalog.
 * Guilds and the pet boards have a row of their own in the sidebar.
 */
export const LEADERBOARD_CHILDREN: NavChild[] = LEADERBOARD_PAGES.filter(
	({ href }) => OWN_ADDRESS.includes(href) || href.startsWith("/leaderboards/")
).map(({ plain: _plain, ...page }) => page);
