// The launcher's two menus, the sidebar and the account menu, as the player
// arranged them (#849): an item goes from one to the other in the Customise
// mode, on the same rules as titan.tf (@hype/contracts/nav-places).
import type { NavLayout } from "@hype/contracts/nav-layout";
import type { ArrangedSection } from "@hype/contracts/nav-layout-merge";
import {
	arrangePlaces,
	hideInPlace,
	movePlace,
	type PlaceRules,
} from "@hype/contracts/nav-places";

import {
	accountItems,
	activeNav,
	type NavItem,
	PROFILE_ID,
	SETTINGS_ID,
	SIDEBAR_ITEMS,
} from "./sidebar-items";

/** The sidebar and the account menu. */
export type NavPlace = "main" | "menu";

const idsOf = (items: readonly NavItem[]) => items.map((item) => item.id);

export const NAV_RULES: PlaceRules = {
	places: { main: idsOf(SIDEBAR_ITEMS), menu: idsOf(accountItems()) },
};

export interface NavPlaces {
	/** The open page's item, if it is in one of the menus. */
	here: string | null;
	itemOf: (id: string) => NavItem | undefined;
	/** Settings and the open page: they move, but always show. */
	locked: ReadonlySet<string>;
	/** Both menus with all their items, hidden ones too (the Customise mode). */
	places: Record<string, ArrangedSection>;
	/** What a menu shows, in the player's order. */
	rows: (place: NavPlace) => NavItem[];
}

/** The menus at the address `current` (`home`, `site/forum/42`). */
export function navPlaces(
	layout: NavLayout | null,
	current: string,
	steamId?: string | null
): NavPlaces {
	const items = [...SIDEBAR_ITEMS, ...accountItems(steamId)];
	const byId = new Map(items.map((item) => [item.id, item]));
	const here = activeNav(items, current).top;
	const locked = new Set(here ? [SETTINGS_ID, here] : [SETTINGS_ID]);
	const places = arrangePlaces(layout, NAV_RULES, {
		locked,
		sees: (id) => id !== PROFILE_ID || Boolean(steamId),
	});
	return {
		here,
		itemOf: (id) => byId.get(id),
		locked,
		places,
		rows: (place) =>
			(places[place]?.shown ?? []).flatMap((id) => byId.get(id) ?? []),
	};
}

/** Hides or shows an item; Settings and the open page stay. */
export const hideItem = (
	layout: NavLayout | null,
	{ locked }: Pick<NavPlaces, "locked">,
	id: string,
	hidden: boolean,
	now = new Date()
): NavLayout | null =>
	hideInPlace(layout, NAV_RULES, { hidden, id, locked, now });

/**
 * Moves a sidebar item one visible step up (-1) or down (1): past the next
 * one that shows, so hidden items in between don't make a move look stuck.
 * The same layout comes back at either end.
 */
export function stepItem(
	layout: NavLayout | null,
	{ places }: Pick<NavPlaces, "places">,
	id: string,
	by: -1 | 1,
	now = new Date()
): NavLayout | null {
	const place: NavPlace = "main";
	const { all = [], shown = [] } = places[place] ?? {};
	const neighbour = shown[shown.indexOf(id) + by];
	if (!shown.includes(id) || neighbour === undefined) {
		return layout;
	}
	const others = all.filter((other) => other !== id);
	const after =
		by === 1 ? neighbour : (others[others.indexOf(neighbour) - 1] ?? null);
	return movePlace(layout, NAV_RULES, { after, id, now, place });
}
