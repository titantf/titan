import type { SubNavItem } from "@/components/site/sub-nav";
import { LEADERBOARD_PAGES, SEASONS_HREF } from "@/config/leaderboard-pages";

/**
 * The leaderboards' tabs: the same boards in the same order as under Stats in
 * the sidebar (config/leaderboard-pages.ts, #1334). The player boards keep the
 * chosen scope (`?region=` / `?country=`) from tab to tab; the `plain` ones
 * have no scope. `/leaderboards` shows the running season, so Seasons is lit
 * there too. Kept out of sub-nav.tsx: a server component cannot read a
 * value exported by a client module.
 */
export const LEADERBOARD_NAV: SubNavItem[] = LEADERBOARD_PAGES.map(
	({ href, plain, title }) => ({
		alsoAt: href === SEASONS_HREF ? "/leaderboards" : undefined,
		href,
		plain,
		title,
	})
);
