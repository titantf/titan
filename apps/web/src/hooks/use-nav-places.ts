"use client";

import type { ArrangedSection } from "@hype/contracts/nav-layout-merge";
import { arrangePlaces, holderOf, placesOf } from "@hype/contracts/nav-places";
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
import type { NavChild, NavEntry } from "@/config/nav-types";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { useNav } from "@/hooks/use-nav-layout";
import { useNavTitles } from "@/i18n/nav-titles";
import { useT } from "@/i18n/provider";
import { viewerOf } from "@/lib/staff-role";

/** A row of a menu: a page, or a submenu; with its subitems. */
export interface NavRow {
	/** Its subitems and the pages under it are the entry's `children`. */
	entry: NavEntry;
	/** Off for a submenu: it has no page of its own. */
	head: boolean;
	id: string;
	/**
	 * The pages the account menu opens beside the row: its own page first,
	 * then its subitems. None for a row without subitems.
	 */
	pages?: NavEntry[];
}

export interface NavPlaces {
	/** An item by its id, as this viewer gets it (not a submenu). */
	entry: (id: string) => NavEntry | undefined;
	/** The open page's item, if it is in one of the menus. */
	here: string | null;
	/** Whether the player hid an item, or the item it is under. */
	isHidden: (id: string) => boolean;
	/** Settings, the open page and the item each is under: they always show. */
	locked: ReadonlySet<string>;
	/** Every place with all its items, hidden ones too (the Customise mode). */
	places: Record<string, ArrangedSection>;
	/** What a menu shows, in the player's order. */
	rows: (place: NavPlace) => NavRow[];
}

/** A page under a row, with the pages that always stay with it. */
const childOf = ({ children, ...page }: NavEntry): NavChild => ({
	adultOnly: page.adultOnly,
	apart: page.apart,
	auth: page.auth,
	flag: page.flag,
	href: page.href as Route,
	icon: page.icon,
	id: page.id,
	minRole: page.minRole,
	pages: children,
	shortcut: page.shortcut,
	signedOut: page.signedOut,
	title: page.title,
});

/** A submenu as a row of the sidebar: it opens its first page of ours. */
function submenuEntry(menu: NavSubmenu, pages: NavEntry[]): NavEntry {
	const lead = pages.find((page) => !page.external) ?? pages[0];
	return {
		children: pages.map(childOf),
		href: (lead?.href ?? "/") as Route,
		icon: menu.icon,
		title: menu.title,
	};
}

/** An item with the subitems the player gave it, as one row. */
function itemRow(id: string, entry: NavEntry, subitems: NavEntry[]): NavRow {
	if (entry.external || subitems.length === 0) {
		return { entry, head: true, id };
	}
	return {
		entry: {
			...entry,
			children: [...(entry.children ?? []), ...subitems.map(childOf)],
		},
		head: true,
		id,
		pages: [entry, ...subitems],
	};
}

const holds = (id: string) => NAV_RULES.holds?.[id] ?? "";

/** The sidebar and the account menu as this viewer arranged them. */
export function useNavPlaces(): NavPlaces {
	const layout = useNav()?.layout ?? null;
	const pathname = usePathname();
	const { data: me } = useMe();
	const flags = useFlags();
	const viewer = viewerOf(me);
	const t = useT();
	const titled = useNavTitles();

	const opens = (id: string): boolean => {
		const entry = NAV_ENTRIES.get(id);
		return entry !== undefined && isNavVisible(entry, viewer, flags);
	};
	const at = placesOf(layout, NAV_RULES);
	/** The item another one is under. */
	const above = (id: string) => holderOf(NAV_RULES, at.get(id) ?? "");
	const pages = [...NAV_ENTRIES.keys()].filter(opens);
	// A submenu is there while it holds a page, or would by default.
	const submenus = new Set(
		NAV_SUBMENUS.filter(
			({ place }) =>
				NAV_RULES.places[place]?.some(opens) ||
				pages.some((id) => at.get(id) === place)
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
		const main = above(id);
		if (main !== undefined) {
			locked.add(main);
		}
	}

	const shows = new Set([...pages, ...submenus]);
	const places = arrangePlaces(layout, NAV_RULES, {
		locked,
		sees: (id) => shows.has(id),
	});
	const entry = (id: string): NavEntry | undefined => {
		const found = NAV_ENTRIES.get(id);
		if (!found) {
			return;
		}
		if (id === ADMIN_ID) {
			return titled({ ...found, title: consoleName(viewer?.role) });
		}
		// "Market" says enough under Contracts, not next to the Market.
		const away = !NAV_RULES.places[at.get(id) ?? ""]?.includes(id);
		return titled(
			found.longTitle && away ? { ...found, title: found.longTitle } : found
		);
	};
	const shownIn = (place: string) => places[place]?.shown ?? [];
	const rows = (place: NavPlace): NavRow[] =>
		shownIn(place).flatMap((id): NavRow[] => {
			const inside = shownIn(holds(id)).flatMap((page) => entry(page) ?? []);
			const menu = submenuOf(id);
			if (menu) {
				const row = submenuEntry({ ...menu, title: t(menu.title) }, inside);
				return inside.length > 0
					? [{ entry: row, head: false, id, pages: inside }]
					: [];
			}
			const found = entry(id);
			return found ? [itemRow(id, found, inside)] : [];
		});
	const isHidden = (id: string): boolean => {
		const main = above(id);
		return (
			(places[at.get(id) ?? ""]?.hidden.includes(id) ?? false) ||
			(main !== undefined && isHidden(main))
		);
	};
	// The most exact one: the Bank's Orders, not the Bank.
	const [here = null] = open.toSorted(
		(a, b) =>
			(NAV_ENTRIES.get(b)?.href.length ?? 0) -
			(NAV_ENTRIES.get(a)?.href.length ?? 0)
	);
	return { entry, here, isHidden, locked, places, rows };
}
