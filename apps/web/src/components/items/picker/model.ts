// The shared item picker's rules (#937): search, filters and sort over the
// items a feature hands it. Pure functions, so every picker on the site
// finds, filters and orders items the same way.

import { plainText } from "@hype/contracts/colour-codes";
import { itemSearchMatcher, itemSearchText } from "@hype/contracts/item-search";
import {
	compareTypeFilters,
	itemFilterKeys,
	typeFilterTest,
} from "@hype/contracts/item-type-filter";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { ITEM_QUALITIES, normalizeQuality } from "@hype/contracts/items";
import { petPower } from "@hype/contracts/pets/battle";
import { SHINY_LABEL } from "@hype/contracts/shiny";

import { asKnown } from "../present";
import type { SiteItem } from "../preview/preview-from";

/**
 * One item a player can pick (a copy, a stack or a catalogue item). Hand over
 * the whole item: the tile and its card show what the copy has (#1621).
 */
export interface PickerItem extends SiteItem {
	/** When it came into the inventory, ISO: the "Newest" sort. */
	addedAt?: string | null;
	/** Why it cannot be picked here (shown greyed out with this), or null. */
	blocked?: string | null;
	/** TF2 classes it is for, when the data knows. */
	classes?: readonly string[] | null;
	/** Copies in this stack (a badge when more than 1). */
	count?: number | null;
	id: string;
	image: string;
	/** Catalogue id: the preview card reads what the tile lacks. */
	itemId?: string | null;
	quality: string;
	/** False for a copy that cannot be traded; null or absent when unknown. */
	tradable?: boolean | null;
	/**
	 * Value in cents (shop or market price), or in any one unit the whole list
	 * shares: the value sorts. Never shown.
	 */
	valueCents?: number | null;
}

export type PickerSort =
	| "given"
	| "popular"
	| "newest"
	| "oldest"
	| "level"
	| "worn"
	| "value-desc"
	| "value-asc"
	| "name"
	| "rarity"
	| "strength";

export const SORT_LABELS: Record<PickerSort, string> = {
	given: "Suggested order",
	level: "Highest level",
	name: "Name (A to Z)",
	newest: "Newest first",
	oldest: "Oldest first",
	popular: "Popular",
	rarity: "Rarest first",
	strength: "Strongest pets first",
	"value-asc": "Lowest value",
	"value-desc": "Highest value",
	worn: "Most worn first",
};

export interface PickerQuery {
	/** Only this TF2 class ("" for any). */
	cls: string;
	/** Only copies with a paint on. */
	paintedOnly: boolean;
	/** Only picked items. */
	pickedOnly: boolean;
	/** Only this quality ("" for any). */
	quality: string;
	search: string;
	/** Only Shiny copies (#313). */
	shinyOnly: boolean;
	sort: PickerSort;
	/** Only items that can be traded. */
	tradableOnly: boolean;
	/** Only this type ("" for any). */
	type: string;
	/** Only Unusual copies (#1724). */
	unusualOnly: boolean;
}

/** The default sort is Popular: keys and metal first (#1366). */
export const EMPTY_QUERY: PickerQuery = {
	cls: "",
	paintedOnly: false,
	pickedOnly: false,
	quality: "",
	search: "",
	shinyOnly: false,
	sort: "popular",
	tradableOnly: false,
	type: "",
	unusualOnly: false,
};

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

/** Whether `search` finds an item by its name, type, quality, Shiny mark or Unusual effect: the one item search. */
export function itemSearch(search: string): (item: PickerItem) => boolean {
	if (search.trim() === "") {
		return () => true;
	}
	const found = itemSearchMatcher(search);
	return ({ name, quality, shiny, type, unusual }) =>
		found(
			itemSearchText(
				{ name, quality },
				type ?? "",
				itemTypeName(type ?? ""),
				[shiny ? SHINY_LABEL : "", unusual ? `Unusual ${unusual.name}` : ""]
					.filter(Boolean)
					.join(" ")
			)
		);
}

const NAMES = new Intl.Collator("en", { sensitivity: "base" });

/** Behind every weapon that wears: at most 2, a reinforced one's 200%. */
const NEVER_WEARS = 3;

/** How much of its full durability a weapon has left (#1898). */
const durability = ({ wear }: PickerItem): number =>
	wear ? wear.left / wear.max : NEVER_WEARS;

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
	level: (item) => -(item.level ?? 0),
	name: null,
	newest: (item) => -time(item),
	oldest: time,
	popular: popularRank,
	rarity: (item) => -rarityRank(item.quality),
	strength: ({ pet }) => (pet?.stats ? -petPower(pet.stats) : 0),
	"value-asc": (item) => item.valueCents ?? 0,
	"value-desc": (item) => -(item.valueCents ?? 0),
	worn: durability,
};

/** Popular: past the staples, the most valuable first, then by name. */
const THEN_KEY: Partial<Record<PickerSort, (item: PickerItem) => number>> = {
	popular: (item) => -(item.valueCents ?? 0),
};

/** The test of the filters for an item; `seen` is what it shows as. */
function filterTest(query: PickerQuery, picked: ReadonlySet<string>) {
	const fitsType = typeFilterTest(query.type);
	return (item: PickerItem, seen: PickerItem): boolean =>
		(!query.pickedOnly || picked.has(item.id)) &&
		(!query.tradableOnly || item.tradable !== false) &&
		(!query.shinyOnly || Boolean(seen.shiny)) &&
		(!query.unusualOnly || Boolean(seen.unusual)) &&
		(!query.paintedOnly || Boolean(seen.paint)) &&
		fitsType(seen) &&
		(!query.quality || sameQuality(seen.quality, query.quality)) &&
		(!query.cls || (item.classes ?? []).includes(query.cls));
}

/**
 * The items to show for a query, in order. Items that cannot be picked go
 * after the ones that can (they stay listed, greyed out, with the reason).
 * The sort is stable: ties keep the order the feature handed in. A present from
 * someone else is found and sorted as the present, so the picker never says
 * what is inside; your own goes by the item you wrapped.
 */
export function pickerResults<T extends PickerItem>(
	items: readonly T[],
	query: PickerQuery,
	picked: ReadonlySet<string>
): T[] {
	const found = itemSearch(query.search);
	const passes = filterTest(query, picked);
	const out = items
		.map((item) => ({ item, seen: asKnown(item) }))
		.filter(({ item, seen }) => passes(item, seen) && found(seen));
	const keyOf = SORT_KEY[query.sort];
	const thenOf = THEN_KEY[query.sort];
	const byName = query.sort === "name" || query.sort === "popular";
	return out
		.map(({ item, seen }, index) => ({
			blocked: item.blocked ? 1 : 0,
			index,
			item,
			key: keyOf ? keyOf(seen) : 0,
			name: byName ? plainText(seen.name) : "",
			tieKey: thenOf ? thenOf(seen) : 0,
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

/** A value to filter by, with how many items have it when that says something. */
export interface FilterValue {
	count?: number;
	value: string;
}

export interface Facet extends FilterValue {
	count: number;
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
export function pickerFacets(given: readonly PickerItem[]): {
	classes: Facet[];
	qualities: Facet[];
	types: Facet[];
} {
	const items = given.map(asKnown);
	return {
		classes: facet(items.flatMap((i) => i.classes ?? [])).sort((a, b) =>
			a.value.localeCompare(b.value)
		),
		qualities: facet(items.map((i) => qualityKey(i.quality))).sort(
			(a, b) =>
				rarityRank(b.value) - rarityRank(a.value) ||
				a.value.localeCompare(b.value)
		),
		types: facet(items.flatMap(itemFilterKeys)).sort((a, b) =>
			compareTypeFilters(a.value, b.value)
		),
	};
}

/** True when the list mixes tradable and untradable items (the toggle helps). */
export const hasTradableChoice = (items: readonly PickerItem[]): boolean =>
	items.some((i) => i.tradable === false) &&
	items.some((i) => i.tradable !== false);

/** True when the list mixes Unusual and plain copies (#1724). */
export const hasUnusualChoice = (items: readonly PickerItem[]): boolean =>
	items.some((i) => asKnown(i).unusual) &&
	items.some((i) => !asKnown(i).unusual);

/** True when the list mixes Shiny and plain copies (#313). */
export const hasShinyChoice = (items: readonly PickerItem[]): boolean =>
	items.some((i) => asKnown(i).shiny) && items.some((i) => !asKnown(i).shiny);

/** True when the list mixes painted and plain copies. */
export const hasPaintedChoice = (items: readonly PickerItem[]): boolean =>
	items.some((i) => asKnown(i).paint) && items.some((i) => !asKnown(i).paint);

/**
 * The sorts the data allows: no value sort without values, and so on.
 * `given` adds "Suggested order" first, for a feature whose own order matters.
 */
export function pickerSorts(
	items: readonly PickerItem[],
	given = false
): PickerSort[] {
	const hasTime = items.some((i) => i.addedAt);
	const hasLevel = items.some((i) => asKnown(i).level);
	const hasWear = items.some((i) => asKnown(i).wear);
	const hasPet = items.some((i) => asKnown(i).pet);
	const hasValue = items.some((i) => (i.valueCents ?? 0) > 0);
	return [
		...(given ? (["given"] as const) : []),
		"popular",
		...(hasTime ? (["newest", "oldest"] as const) : []),
		...(hasLevel ? (["level"] as const) : []),
		...(hasWear ? (["worn"] as const) : []),
		...(hasPet ? (["strength"] as const) : []),
		...(hasValue ? (["value-desc", "value-asc"] as const) : []),
		"rarity",
		"name",
	];
}

export interface PickerOffer {
	facets: ReturnType<typeof pickerFacets>;
	painted: boolean;
	shiny: boolean;
	sorts: PickerSort[];
	tradable: boolean;
	unusual: boolean;
}

/** Every filter and sort `items` have a use for. */
export const pickerOffer = (
	items: readonly PickerItem[],
	given = false
): PickerOffer => ({
	facets: pickerFacets(items),
	painted: hasPaintedChoice(items),
	shiny: hasShinyChoice(items),
	sorts: pickerSorts(items, given),
	tradable: hasTradableChoice(items),
	unusual: hasUnusualChoice(items),
});

/**
 * The query as it counts for these items: a sort or switch they have no use
 * for is off, and so is "Picked" with no picks. `kept`: the choices come from
 * an earlier visit, so a type, rarity or class no item has now is off too.
 */
export function usableQuery(
	query: PickerQuery,
	{ facets, painted, shiny, sorts, tradable, unusual }: PickerOffer,
	{ kept, picks }: { kept: boolean; picks: number }
): PickerQuery {
	const held = (value: string, among: readonly Facet[]): string =>
		!kept || among.some((f) => f.value === value) ? value : "";
	return {
		cls: held(query.cls, facets.classes),
		paintedOnly: query.paintedOnly && painted,
		pickedOnly: query.pickedOnly && picks > 0,
		quality: held(query.quality, facets.qualities),
		search: query.search,
		shinyOnly: query.shinyOnly && shiny,
		sort: sorts.includes(query.sort) ? query.sort : (sorts[0] ?? "name"),
		tradableOnly: query.tradableOnly && tradable,
		type: held(query.type, facets.types),
		unusualOnly: query.unusualOnly && unusual,
	};
}
