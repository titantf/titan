import { ACCOUNT_MENU_ROWS } from "./account-menu";
import { navGroups } from "./nav-groups";
import type { NavEntry, NavGroup, NavItem } from "./nav-types";

export { navGroups } from "./nav-groups";
export { internalItems, isActivePath, isNavVisible } from "./nav-rules";
export type {
	ExternalNavItem,
	NavChild,
	NavEntry,
	NavGroup,
	NavItem,
	NavLink,
} from "./nav-types";

/**
 * The server list. It has no row of its own: the rail's blue Play button and
 * the phone's lightning button lead there and light up on it, so its pages
 * do not open or mark "More" either. While no game server is registered the
 * section is held off (the `servers` switch): both buttons are gone and the
 * palette drops its entries.
 */
export const PLAY_HREF = "/servers";

/**
 * The rail's first level, in order. Everything else sits under "More" (and
 * stays in the command palette). Each href is an item of `navGroups`.
 */
export const PRIMARY_NAV_HREFS: readonly string[] = [
	"/",
	"/notifications",
	"/forum",
	// No "/servers": the rail's blue Play button and the phone's lightning
	// button open the server list (rail-play.tsx, bottom-tabs.tsx).
	"/shop",
	"/market",
	"/arcade",
	"/inventory",
	"/sfm",
	"/leaderboards",
];

/** Search has its own place under Home in the rail and the drawer (nav-list.tsx). */
const isPrimary = (item: NavEntry) =>
	PRIMARY_NAV_HREFS.includes(item.href) || item.href === "/search";

/** Rail entries of the first level, in `PRIMARY_NAV_HREFS` order. */
export const primaryNav: NavItem[] = PRIMARY_NAV_HREFS.flatMap((href) =>
	navGroups.flatMap((group) =>
		group.items.filter(
			(item): item is NavItem => !item.external && item.href === href
		)
	)
);

/** "More" names a few catalog groups for what is left of them in the rail. */
const MORE_TITLES: Record<string, string> = {
	Home: "Discover",
	// Maps, Stats and World Map: the server list itself is the Play button.
	Servers: "Game",
};

/**
 * The groups of the "More" section: every entry that is not first level,
 * except the server list (Play leads there; its Random join and Disconnects
 * are buttons on that page) and the account, help and legal pages (the
 * account menu). The command palette still lists them all.
 */
export const moreNavGroups: NavGroup[] = navGroups
	.map((group) => ({
		items: group.items.filter(
			(item) =>
				!(
					isPrimary(item) ||
					item.href === PLAY_HREF ||
					ACCOUNT_MENU_ROWS.has(item.href)
				)
		),
		title: MORE_TITLES[group.title] ?? group.title,
	}))
	.filter((group) => group.items.length > 0);
