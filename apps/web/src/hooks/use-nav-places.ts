"use client";

import type { ArrangedSection } from "@hype/contracts/nav-layout-merge";
import { arrangePlaces, placeOf } from "@hype/contracts/nav-places";
import type { Route } from "next";
import { usePathname } from "next/navigation";

import { consoleName } from "@/config/console-name";
import { isInSection, isNavVisible } from "@/config/nav";
import {
	ADMIN_ID,
	NAV_ENTRIES,
	NAV_RULES,
	NAV_SUBMENUS,
	type NavPlace,
	type NavSubmenu,
	SETTINGS_ID,
	submenuOf,
} from "@/config/nav-places";
import type { NavEntry } from "@/config/nav-types";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { useNav } from "@/hooks/use-nav-layout";
import { viewerOf } from "@/lib/staff-role";

/** A row of a menu: a page, or a submenu with its pages. */
export interface NavRow {
	entry: NavEntry;
	id: string;
	/** The pages of a submenu, never empty. */
	pages?: NavEntry[];
}

export interface NavPlaces {
	/** An item by its id, as this viewer gets it (not a submenu). */
	entry: (id: string) => NavEntry | undefined;
	/** The open page's item, if it is in one of the menus. */
	here: string | null;
	/** Whether the player hid an item, or the submenu it is in. */
	isHidden: (id: string) => boolean;
	/** Settings, the open page and the submenu each is in: they always show. */
	locked: ReadonlySet<string>;
	/** Every place with all its items, hidden ones too (the Customise mode). */
	places: Record<string, ArrangedSection>;
	/** What a menu shows, in the player's order. */
	rows: (place: NavPlace) => NavRow[];
}

/** A submenu as a row of the sidebar: it opens its first page of ours. */
function submenuEntry(menu: NavSubmenu, pages: NavEntry[]): NavEntry {
	const lead = pages.find((page) => !page.external) ?? pages[0];
	return {
		children: pages.map((page) => ({
			href: page.href as Route,
			title: page.title,
		})),
		href: (lead?.href ?? "/") as Route,
		icon: menu.icon,
		title: menu.title,
	};
}

/** The sidebar and the account menu as this viewer arranged them. */
export function useNavPlaces(): NavPlaces {
	const layout = useNav()?.layout ?? null;
	const pathname = usePathname();
	const { data: me } = useMe();
	const flags = useFlags();
	const viewer = viewerOf(me);

	const opens = (id: string): boolean => {
		const entry = NAV_ENTRIES.get(id);
		return entry !== undefined && isNavVisible(entry, viewer, flags);
	};
	const pages = [...NAV_ENTRIES.keys()].filter(opens);
	// A submenu is there while it holds a page, or would by default.
	const submenus = new Set(
		NAV_SUBMENUS.filter(
			({ place }) =>
				NAV_RULES.places[place]?.some(opens) ||
				pages.some((id) => placeOf(layout, NAV_RULES, id) === place)
		).map((menu) => menu.id)
	);

	const open = pages.filter((id) => {
		const entry = NAV_ENTRIES.get(id);
		return (
			entry && !entry.external && isInSection(entry, pathname, viewer, flags)
		);
	});
	const locked = new Set(open);
	if (opens(SETTINGS_ID)) {
		locked.add(SETTINGS_ID);
	}
	for (const id of [...locked]) {
		const place = placeOf(layout, NAV_RULES, id);
		const menu = NAV_SUBMENUS.find((submenu) => submenu.place === place);
		if (menu) {
			locked.add(menu.id);
		}
	}

	const shows = new Set([...pages, ...submenus]);
	const places = arrangePlaces(layout, NAV_RULES, {
		locked,
		sees: (id) => shows.has(id),
	});
	const entry = (id: string): NavEntry | undefined => {
		const found = NAV_ENTRIES.get(id);
		return found && id === ADMIN_ID
			? { ...found, title: consoleName(viewer?.role) }
			: found;
	};
	const shownIn = (place: NavPlace) => places[place]?.shown ?? [];
	const rows = (place: NavPlace): NavRow[] =>
		shownIn(place).flatMap((id): NavRow[] => {
			const menu = submenuOf(id);
			if (menu) {
				const inside = shownIn(menu.place).flatMap((page) => entry(page) ?? []);
				return inside.length > 0
					? [{ entry: submenuEntry(menu, inside), id, pages: inside }]
					: [];
			}
			const found = entry(id);
			return found ? [{ entry: found, id }] : [];
		});
	const isHidden = (id: string): boolean => {
		const place = placeOf(layout, NAV_RULES, id);
		if (place === undefined) {
			return false;
		}
		const menu = NAV_SUBMENUS.find((submenu) => submenu.place === place);
		return (
			Boolean(places[place]?.hidden.includes(id)) ||
			(menu !== undefined && isHidden(menu.id))
		);
	};
	return { entry, here: open[0] ?? null, isHidden, locked, places, rows };
}
