// The shared item picker's rules (#937): search, filters and sort over the
// items a feature hands it. Pure functions, so every picker on the site
// finds, filters and orders items the same way.

import { plainText } from "@hype/contracts/colour-codes";
import { itemFilterType, itemTypeName } from "@hype/contracts/item-type-names";
import { ITEM_QUALITIES, normalizeQuality } from "@hype/contracts/items";
import type { UnusualEffectView } from "@hype/contracts/unusual-effects";
import type { WeaponWear } from "@hype/contracts/weapon-wear";

/** One item a player can pick (a copy, a stack or a catalogue item). */
export interface PickerItem {
	/** When it came into the inventory, ISO: the "Newest" sort. */
	addedAt?: string | null;
	/** Why it cannot be picked here (shown greyed out with this), or null. */
	blocked?: string | null;
	/** TF2 classes it is for, when the data knows. */
	classes?: readonly string[] | null;
	/** Copies in this stack (a badge when more than 1). */
	count?: number | null;
	function?: string | null;
	id: string;
	image: string;
	/** Catalogue id: the preview card reads what the tile lacks. */
	itemId?: string | null;
	name: string;
	quality: string;
	/** False for a copy that cannot be traded; null or absent when unknown. */
	tradable?: boolean | null;
	type?: string | null;
	/** The effect of an Unusual title (#1449). */
	unusual?: UnusualEffectView | null;
	/**
	 * Value in cents (shop or market price), or in any one unit the whole list
	 * shares: the value sorts. Never shown.
	 */
	valueCents?: number | null;
	/** Durability left of a weapon kept in MvM (#1599), for the hover card. */
	wear?: WeaponWear | null;
}

export type PickerSort =
	| "given"
	| "popular"
	| "newest"
	| "oldest"
	| "value-desc"
	| "value-asc"
	| "name"
	| "rarity";

export const SORT_LABELS: Record<PickerSort, string> = {
	given: "Suggested order",
	name: "Name (A to Z)",
	newest: "Newest first",
	oldest: "Oldest first",
	popular: "Popular",
	rarity: "Rarest first",
	"value-asc": "Lowest value",
	"value-desc": "Highest value",
};

export interface PickerQuery {
	/** Only this TF2 class ("" for any). */
	cls: string;
	/** Only picked items. */
	pickedOnly: boolean;
	/** Only this quality ("" for any). */
	quality: string;
	search: string;
	sort: PickerSort;
	/** Only items that can be traded. */
	tradableOnly: boolean;
	/** Only this type ("" for any). */
	type: string;
}

/** The default sort is Popular: keys and metal first (#1366). */
export const EMPTY_QUERY: PickerQuery = {
	cls: "",
	pickedOnly: false,
	quality: "",
	search: "",
	sort: "popular",
	tradableOnly: false,
	type: "",
};

const SPACES = /\s+/;

/**
 * TF2's own qualities, least to most rare, for a Steam backpack (#1366): the
 * site's rarities (Common to Titanium) do not name them. Staff qualities
 * (Self-Made, Community, Valve) are the rarest.
 */
const TF2_QUALITIES = [
	"Normal",
	"Unique",
	"Decorated Weapon",
	"Vintage",
	"Genuine",
	"Strange",
	"Haunted",
	"Collector's",
	"Unusual",
	"Self-Made",
	"Community",
	"Valve",
] as const;

const RARITY = new Map<string, number>([
	...TF2_QUALITIES.map((q, i): [string, number] => [q.toLowerCase(), i]),
	...ITEM_QUALITIES.map((q, i): [string, number] => [q.toLowerCase(), i]),
]);

/**
 * One name per quality, whatever its case: the site's rarity name, else the
 * quality as given (a TF2 quality from a Steam backpack).
 */
export const qualityKey = (quality: string): string =>
	normalizeQuality(quality) ?? quality.trim();

/** Rank of a quality, rarest highest (unknown qualities rank lowest). */
export const rarityRank = (quality: string): number =>
	RARITY.get(qualityKey(quality).toLowerCase()) ?? -1;

const sameQuality = (a: string, b: string): boolean =>
	qualityKey(a).toLowerCase() === qualityKey(b).toLowerCase();

/**
 * The most traded items, most traded first: the Popular sort puts them on
 * top (#1366). Names are plain and lower-case.
 */
const STAPLES = [
	"mann co. supply crate key",
	"refined metal",
	"reclaimed metal",
	"scrap metal",
	"tour of duty ticket",
	"squad surplus voucher",
	"name tag",
	"description tag",
];
const STAPLE_RANK = new Map(STAPLES.map((name, i) => [name, i]));
/** Types that trade like money, after the named staples. */
const STAPLE_TYPES = new Set(["key", "metal", "currency", "gift card"]);

/** Where an item stands in the Popular sort, lowest first. */
export function popularRank(item: PickerItem): number {
	const named = STAPLE_RANK.get(plainText(item.name).trim().toLowerCase());
	if (named !== undefined) {
		return named;
	}
	return STAPLE_TYPES.has((item.type ?? "").toLowerCase())
		? STAPLES.length
		: STAPLES.length + 1;
}

/** Lower-case words of a name with colour codes removed. */
const searchable = (item: PickerItem): string =>
	`${plainText(item.name)} ${item.type ?? ""} ${itemTypeName(item.type ?? "")} ${item.quality}`.toLowerCase();

/** True when every word of the search is in the item's name, type or quality. */
export function matchesSearch(item: PickerItem, search: string): boolean {
	const words = search.toLowerCase().split(SPACES).filter(Boolean);
	if (words.length === 0) {
		return true;
	}
	const text = searchable(item);
	return words.every((word) => text.includes(word));
}

const NAMES = new Intl.Collator("en", { sensitivity: "base" });

const time = (item: PickerItem): number =>
	item.addedAt ? Date.parse(item.addedAt) || 0 : 0;

/**
 * The number each sort orders by, lowest first, read once per item (a big
 * inventory sorts 25 000 copies: parsing a date or a name in every
 * comparison made each pick and filter slow). Null: no number ("given"
 * keeps the feature's order, "name" compares the names).
 */
const SORT_KEY: Record<PickerSort, ((item: PickerItem) => number) | null> = {
	given: null,
	name: null,
	newest: (item) => -time(item),
	oldest: time,
	popular: popularRank,
	rarity: (item) => -rarityRank(item.quality),
	"value-asc": (item) => item.valueCents ?? 0,
	"value-desc": (item) => -(item.valueCents ?? 0),
};

/** Popular: past the staples, the most valuable first, then by name. */
const THEN_KEY: Partial<Record<PickerSort, (item: PickerItem) => number>> = {
	popular: (item) => -(item.valueCents ?? 0),
};

/**
 * The items to show for a query, in order. Items that cannot be picked go
 * after the ones that can (they stay listed, greyed out, with the reason).
 * The sort is stable: ties keep the order the feature handed in.
 */
export function pickerResults<T extends PickerItem>(
	items: readonly T[],
	query: PickerQuery,
	picked: ReadonlySet<string>
): T[] {
	const out = items.filter(
		(item) =>
			(!query.pickedOnly || picked.has(item.id)) &&
			(!query.tradableOnly || item.tradable !== false) &&
			(!query.type || itemFilterType(item.type ?? "") === query.type) &&
			(!query.quality || sameQuality(item.quality, query.quality)) &&
			(!query.cls || (item.classes ?? []).includes(query.cls)) &&
			matchesSearch(item, query.search)
	);
	const keyOf = SORT_KEY[query.sort];
	const thenOf = THEN_KEY[query.sort];
	const byName = query.sort === "name" || query.sort === "popular";
	return out
		.map((item, index) => ({
			blocked: item.blocked ? 1 : 0,
			index,
			item,
			key: keyOf ? keyOf(item) : 0,
			name: byName ? plainText(item.name) : "",
			tieKey: thenOf ? thenOf(item) : 0,
		}))
		.sort(
			(a, b) =>
				a.blocked - b.blocked ||
				a.key - b.key ||
				a.tieKey - b.tieKey ||
				(byName ? NAMES.compare(a.name, b.name) : 0) ||
				a.index - b.index
		)
		.map(({ item }) => item);
}

export interface Facet {
	count: number;
	value: string;
}

const facet = (values: Iterable<string>): Facet[] => {
	const counts = new Map<string, number>();
	for (const value of values) {
		if (value) {
			counts.set(value, (counts.get(value) ?? 0) + 1);
		}
	}
	return [...counts].map(([value, count]) => ({ count, value }));
};

/** The filter options the data allows: only values some item has. */
export function pickerFacets(items: readonly PickerItem[]): {
	classes: Facet[];
	qualities: Facet[];
	types: Facet[];
} {
	return {
		classes: facet(items.flatMap((i) => i.classes ?? [])).sort((a, b) =>
			a.value.localeCompare(b.value)
		),
		qualities: facet(items.map((i) => qualityKey(i.quality))).sort(
			(a, b) =>
				rarityRank(b.value) - rarityRank(a.value) ||
				a.value.localeCompare(b.value)
		),
		types: facet(items.map((i) => itemFilterType(i.type ?? ""))).sort((a, b) =>
			a.value.localeCompare(b.value)
		),
	};
}

/** True when the list mixes tradable and untradable items (the toggle helps). */
export const hasTradableChoice = (items: readonly PickerItem[]): boolean =>
	items.some((i) => i.tradable === false) &&
	items.some((i) => i.tradable !== false);

/**
 * The sorts the data allows: no value sort without values, and so on.
 * `given` adds "Suggested order" first, for a feature whose own order matters.
 */
export function pickerSorts(
	items: readonly PickerItem[],
	given = false
): PickerSort[] {
	const hasTime = items.some((i) => i.addedAt);
	const hasValue = items.some((i) => (i.valueCents ?? 0) > 0);
	return [
		...(given ? (["given"] as const) : []),
		"popular",
		...(hasTime ? (["newest", "oldest"] as const) : []),
		...(hasValue ? (["value-desc", "value-asc"] as const) : []),
		"rarity",
		"name",
	];
}
