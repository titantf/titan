import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import { withoutHeldOff } from "@hype/contracts/feature-switches";

import type { SubNavItem } from "@/components/stats/sub-nav";

/**
 * The four player boards keep the chosen scope (`?region=` / `?country=`)
 * from tab to tab; the standings and the couples page have no scope. The
 * Guilds tab shows only while the API lets guilds answer
 * (`leaderboardTabItems`). Kept out of sub-nav.tsx: a server component cannot
 * read a value exported by a client module.
 */
export const LEADERBOARD_NAV: SubNavItem[] = [
	{ exact: true, href: "/leaderboards", title: "Overall" },
	{ href: "/leaderboards/seasons", title: "Seasons" },
	{ href: "/leaderboards/activity", title: "Activity" },
	{ href: "/leaderboards/arcade", title: "Arcade" },
	{ href: "/leaderboards/countries", plain: true, title: "Countries" },
	{ href: "/leaderboards/dodgeball", title: "Dodgeball League" },
	{ href: "/guilds", plain: true, title: "Guilds" },
	{ href: "/couples", plain: true, title: "Couples" },
];

/**
 * The tabs for these switches, less a tab to a section the API holds off: no
 * Guilds tab while guilds are switched off.
 */
export const leaderboardTabItems = (switches: FeatureSwitches): SubNavItem[] =>
	withoutHeldOff(LEADERBOARD_NAV, switches);
