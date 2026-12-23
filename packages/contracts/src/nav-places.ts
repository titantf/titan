// The menus a player arranges (#849): the sidebar, the account menu and the
// submenus in it are places, and an item can move from one to another. Saved
// as the same NavLayout (./nav-layout), one section per place: an item listed
// in the order of a place that is not its own has moved there. Pure, shared by
// titan.tf and the launcher; order, unknown ids and new items follow
// ./nav-layout-merge.

import type { NavLayout, NavLayoutSection } from "./nav-layout";
import {
	type ArrangedSection,
	arrangeSection,
	mergeOrder,
	sectionOf,
	setHidden,
} from "./nav-layout-merge";

/** Ids in one saved section (NAV_LAYOUT_LIMITS.idsPerSection). */
const MAX_IDS = 64;

export interface PlaceRules {
	/** Whether an item may go to a place; its own place always takes it. */
	fits?: (id: string, place: string) => boolean;
	/** Every place with the items that live there by default, in order. */
	places: Readonly<Record<string, readonly string[]>>;
}

const homeOf = (rules: PlaceRules, id: string): string | undefined =>
	Object.keys(rules.places).find((place) => rules.places[place]?.includes(id));

export const fitsPlace = (
	rules: PlaceRules,
	id: string,
	place: string
): boolean => {
	const home = homeOf(rules, id);
	return (
		home !== undefined &&
		rules.places[place] !== undefined &&
		(home === place || (rules.fits?.(id, place) ?? true))
	);
};

/** The place an item is in now: the one it was moved to, or its own. */
export function placeOf(
	layout: NavLayout | null | undefined,
	rules: PlaceRules,
	id: string
): string | undefined {
	const home = homeOf(rules, id);
	const moved = layout?.sections.find(
		(section) =>
			section.id !== home &&
			section.order.includes(id) &&
			fitsPlace(rules, id, section.id)
	);
	return moved?.id ?? home;
}

/** Every place's full order, with the ids this client does not know. */
function ordersOf(
	layout: NavLayout | null | undefined,
	rules: PlaceRules
): Record<string, string[]> {
	const at = new Map<string, string | undefined>();
	for (const id of Object.values(rules.places).flat()) {
		at.set(id, placeOf(layout, rules, id));
	}
	return Object.fromEntries(
		Object.entries(rules.places).map(([place, own]) => [
			place,
			mergeOrder(
				own.filter((id) => at.get(id) === place),
				sectionOf(layout, place)?.order.filter(
					(id) => !at.has(id) || at.get(id) === place
				)
			),
		])
	);
}

/** What the client shows of a layout: who sees an item, which always show. */
export interface PlaceView {
	locked?: ReadonlySet<string>;
	sees?: (id: string) => boolean;
}

/** The items of every place, in the player's order. */
export function arrangePlaces(
	layout: NavLayout | null | undefined,
	rules: PlaceRules,
	{ locked, sees = () => true }: PlaceView = {}
): Record<string, ArrangedSection> {
	const known = new Set(Object.values(rules.places).flat());
	return Object.fromEntries(
		Object.entries(ordersOf(layout, rules)).map(([place, order]) => [
			place,
			arrangeSection(
				order.filter((id) => known.has(id) && sees(id)),
				{
					hidden: sectionOf(layout, place)?.hidden ?? [],
					id: place,
					order: [],
				},
				locked
			),
		])
	);
}

export interface PlaceMove {
	/** The item it comes to stand behind; null puts it first. */
	after: string | null;
	id: string;
	now?: Date;
	place: string;
}

/**
 * Moves an item behind another one, in its own place or a different one. Its
 * hidden mark goes with it. The same layout comes back when nothing changes.
 */
export function movePlace(
	layout: NavLayout | null,
	rules: PlaceRules,
	{ after, id, now = new Date(), place }: PlaceMove
): NavLayout | null {
	const from = placeOf(layout, rules, id);
	if (from === undefined || after === id || !fitsPlace(rules, id, place)) {
		return layout;
	}
	const before = ordersOf(layout, rules)[place] ?? [];
	const order = before.filter((other) => other !== id);
	const at = after === null ? 0 : order.indexOf(after) + 1;
	if (after !== null && at === 0) {
		return layout;
	}
	order.splice(at, 0, id);
	const same = from === place && order.every((x, i) => x === before[i]);
	if (same || order.length > MAX_IDS) {
		return layout;
	}
	const hidden = sectionOf(layout, from)?.hidden.includes(id) ?? false;
	const without = (ids: readonly string[]) => ids.filter((x) => x !== id);
	const sections = (layout?.sections ?? []).map(
		(section): NavLayoutSection => ({
			...section,
			hidden: without(section.hidden),
			order: without(section.order),
		})
	);
	const next: NavLayoutSection = {
		hidden: [
			...(sections.find((section) => section.id === place)?.hidden ?? []),
			...(hidden ? [id] : []),
		],
		id: place,
		order,
	};
	return {
		sections: [
			...sections.filter((section) => section.id !== place),
			next,
		].filter((section) => section.order.length + section.hidden.length > 0),
		updatedAt: now.toISOString(),
		version: 1,
	};
}

/** Hides or shows an item where it is now. A locked item cannot be hidden. */
export function hideInPlace(
	layout: NavLayout | null,
	rules: PlaceRules,
	input: {
		hidden: boolean;
		id: string;
		locked?: ReadonlySet<string>;
		now?: Date;
	}
): NavLayout | null {
	const place = placeOf(layout, rules, input.id);
	return place === undefined
		? layout
		: setHidden(layout, { ...input, sectionId: place });
}

/** Whether every item is where it lives, in order, with nothing hidden. */
export function isDefaultPlaces(
	layout: NavLayout | null | undefined,
	rules: PlaceRules
): boolean {
	return Object.entries(arrangePlaces(layout, rules)).every(
		([place, { all, hidden }]) => {
			const own = rules.places[place] ?? [];
			return (
				hidden.length === 0 &&
				all.length === own.length &&
				all.every((id, index) => id === own[index])
			);
		}
	);
}
