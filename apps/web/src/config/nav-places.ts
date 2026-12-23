// The menus a player arranges (#849): the sidebar, the account menu
// ("Explore" signed out) and the submenus in it. An item goes from any of
// them to any other in the Customise mode; the rules of a saved layout are
// @hype/contracts/nav-places, hooks/use-nav-places.ts reads it.
import type { PlaceRules } from "@hype/contracts/nav-places";
import {
	ChartColumnIcon,
	ChevronRightIcon,
	CompassIcon,
	LifeBuoyIcon,
	type LucideIcon,
	ScrollTextIcon,
	UserCogIcon,
} from "lucide-react";
import type { Route } from "next";

import { navId } from "@/lib/nav-layout";

import { ACCOUNT_ICONS } from "./account-icons";
import { STUDIO_HREF } from "./account-menu";
import { navGroups, primaryNav } from "./nav";
import type { NavEntry, NavItem, NavLink } from "./nav-types";
import { accountMenus } from "./site-links";

export type MenuId = (typeof accountMenus)[number]["id"];
/** The sidebar, the account menu, and each submenu. */
export type NavPlace = "main" | "menu" | MenuId;

/** A submenu: a row that can move as a whole, and the place its pages are in. */
export interface NavSubmenu {
	icon: LucideIcon;
	id: string;
	place: MenuId;
	title: string;
}

const GROUP_ICONS: Record<MenuId, LucideIcon> = {
	account: UserCogIcon,
	help: LifeBuoyIcon,
	legal: ScrollTextIcon,
	titan: CompassIcon,
};

const groupId = (place: MenuId) => `menu.${place}`;

export const NAV_SUBMENUS: readonly NavSubmenu[] = accountMenus.map((menu) => ({
	icon: GROUP_ICONS[menu.id],
	id: groupId(menu.id),
	place: menu.id,
	title: menu.title,
}));

const SUBMENU_BY_ID = new Map(NAV_SUBMENUS.map((menu) => [menu.id, menu]));

export const submenuOf = (id: string): NavSubmenu | undefined =>
	SUBMENU_BY_ID.get(id);

const INSIGHTS: NavItem = {
	auth: true,
	href: "/insights" as Route,
	icon: ChartColumnIcon,
	title: "Insights",
};

const MENU_HREFS = accountMenus.flatMap((menu) =>
	menu.links.map((link) => link.href)
);

/** A page of a submenu as a menu entry, with the icon it has there. */
function pageEntry({ external, href, ...page }: NavLink): NavEntry {
	const icon = ACCOUNT_ICONS[href] ?? ChevronRightIcon;
	return external
		? { ...page, external, href, icon }
		: {
				...page,
				// "Report a player" is below "Contact support" but a row of its own.
				apart: MENU_HREFS.filter((other) =>
					other.startsWith(`${href}/`)
				) as Route[],
				href: href as Route,
				icon,
			};
}

const catalogEntry = (href: string): NavEntry[] =>
	navGroups.flatMap((group) =>
		group.items.filter((item) => item.href === href)
	);

const ADMIN_HREF = "/admin";

/** Every item that can move, by its id; the submenus are `submenuOf`. */
export const NAV_ENTRIES: ReadonlyMap<string, NavEntry> = new Map(
	[
		...primaryNav,
		INSIGHTS,
		...catalogEntry(STUDIO_HREF),
		...catalogEntry(ADMIN_HREF),
		...accountMenus.flatMap((menu) => menu.links.map(pageEntry)),
	].map((entry) => [navId(entry.href), entry])
);

export const ADMIN_ID = navId(ADMIN_HREF);
/** Settings always shows: it is the way back to everything else. */
export const SETTINGS_ID = navId("/settings/general");

const PLACES: Record<NavPlace, readonly string[]> = {
	...(Object.fromEntries(
		accountMenus.map((menu) => [
			menu.id,
			menu.links.map((link) => navId(link.href)),
		])
	) as Record<MenuId, string[]>),
	main: primaryNav.map((item) => navId(item.href)),
	menu: [
		navId(INSIGHTS.href),
		groupId("account"),
		ADMIN_ID,
		navId(STUDIO_HREF),
		groupId("help"),
		groupId("titan"),
		groupId("legal"),
	],
};

export const NAV_RULES: PlaceRules = {
	// A submenu holds pages, not another submenu.
	fits: (id, place) => !submenuOf(id) || place === "main" || place === "menu",
	places: PLACES,
};
