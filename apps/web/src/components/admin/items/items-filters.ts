// Filters, sorts and views of the staff Items list, kept in the address bar.
import { ITEM_QUALITIES } from "@hype/contracts/items";
import type { ItemKindGroup } from "@hype/contracts/staff-item-kinds";
import {
	ITEM_KIND_GROUP_LABEL,
	ITEM_KIND_GROUPS,
} from "@hype/contracts/staff-item-kinds";
import type {
	StaffItemSort,
	StaffItemState,
} from "@hype/contracts/staff-items";
import {
	STAFF_ITEM_SORTS,
	STAFF_ITEM_STATES,
} from "@hype/contracts/staff-items";

import type { FilterOption } from "@/components/admin/kit/controls";
import type { SelectOption } from "@/components/admin/simple-select";

export const ITEM_FILTER_DEFAULTS = {
	kind: "",
	page: "1",
	q: "",
	quality: "",
	sort: "name",
	state: "",
	type: "",
	view: "table",
};
export type ItemFilters = typeof ITEM_FILTER_DEFAULTS;

export const PAGE_SIZE = 50;
export const MIN_QUERY_LENGTH = 2;
export const ANY = "any";

const SORT_LABEL: Record<StaffItemSort, string> = {
	name: "Name A to Z",
	newest: "Newest first",
	owned: "Most owned",
	priceHigh: "Price high to low",
	priceLow: "Price low to high",
	sold: "Most sold",
};

export const SORT_OPTIONS: SelectOption<StaffItemSort>[] = STAFF_ITEM_SORTS.map(
	(value) => ({ label: SORT_LABEL[value], value })
);

const STATE_LABEL: Record<StaffItemState, string> = {
	discounted: "On sale",
	featured: "Featured",
	giftable: "Giftable",
	hidden: "Hidden from the shop",
	marketable: "Marketable",
	retired: "Retired",
	shop: "In the shop",
	tradable: "Tradable",
};

export const STATE_OPTIONS: SelectOption<StaffItemState | typeof ANY>[] = [
	{ label: "Any state", value: ANY },
	...STAFF_ITEM_STATES.map((value) => ({ label: STATE_LABEL[value], value })),
];

export const KIND_OPTIONS: SelectOption<ItemKindGroup | typeof ANY>[] = [
	{ label: "Any kind", value: ANY },
	...ITEM_KIND_GROUPS.map((value) => ({
		label: ITEM_KIND_GROUP_LABEL[value],
		value,
	})),
];

export const typeOptions = (
	types: readonly string[]
): SelectOption<string>[] => [
	{ label: "Any type", value: ANY },
	...types.map((value) => ({ label: value, value })),
];

/** Quality chips, lowest rarity first, with the counts of the current search. */
export function qualityChips(
	counts: Record<string, number> | undefined,
	selected: string
): FilterOption<string>[] {
	const total = counts
		? Object.values(counts).reduce((sum, n) => sum + n, 0)
		: undefined;
	return [
		{ count: total, label: "All", value: "" },
		...ITEM_QUALITIES.filter(
			(quality) => !counts || quality === selected || (counts[quality] ?? 0) > 0
		).map((quality) => ({
			count: counts?.[quality],
			label: quality,
			value: quality as string,
		})),
	];
}

const oneOf = <T extends string>(
	values: readonly T[],
	value: string,
	fallback: T
): T => (values.includes(value as T) ? (value as T) : fallback);

export const sortOf = (value: string): StaffItemSort =>
	oneOf(STAFF_ITEM_SORTS, value, "name");

export const stateOf = (value: string): StaffItemState | typeof ANY =>
	oneOf([...STAFF_ITEM_STATES, ANY], value, ANY);

export const kindOf = (value: string): ItemKindGroup | typeof ANY =>
	oneOf([...ITEM_KIND_GROUPS, ANY], value, ANY);

export const viewOf = (value: string): "table" | "grid" =>
	value === "grid" ? "grid" : "table";

/** Whether anything narrows the list (for the empty state's wording). */
export const isNarrowed = (filters: ItemFilters): boolean =>
	Boolean(
		filters.q ||
			filters.quality ||
			filters.type ||
			filters.kind ||
			filters.state
	);
