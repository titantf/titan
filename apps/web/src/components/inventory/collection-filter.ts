// The filters of the Collection Book and the Checklist (#1771): which items
// of which section show, and in what order. Section totals never change with
// a filter. Pure: tested in collection-filter.test.ts.
import { defineList, oneOf, word } from "@hype/ui/lib/list-memory";

import {
	EMPTY_QUERY,
	type Facet,
	pickerFacets,
	pickerResults,
} from "@/components/items/picker/model";
import type { CollectionView } from "@/config/collection-views";

import type { CollectionItem, CollectionSection } from "./types";

export const BOOK_STATES = ["missing", "owned", "available"] as const;
export type BookState = (typeof BOOK_STATES)[number];

export const BOOK_SORTS = ["given", "rarity", "name"] as const;
export type BookSort = (typeof BOOK_SORTS)[number];

export const BOOK_SORT_LABELS: Readonly<Record<BookSort, string>> = {
	given: "Common first",
	name: "Name (A to Z)",
	rarity: "Rarest first",
};

/** The section of the weapons kept from MvM, which counts for nothing. */
export const WEAPONS_SECTION = "mvm-weapons";

/** What each page keeps for the next visit (#1623). `?item=` is a link. */
export const BOOK_LISTS = {
	book: bookList("book"),
	checklist: bookList("checklist"),
};

/** On a profile only the sort is kept, apart from your own book's (#3638). */
export const PROFILE_BOOK_LISTS = {
	book: bookList("book", true),
	checklist: bookList("checklist", true),
};

function bookList(view: CollectionView, inProfile = false) {
	return defineList<{
		quality: string;
		section: string;
		sort: BookSort;
		state: BookState | "";
	}>(
		`${inProfile ? "profile-" : ""}collection-${view}`,
		{
			quality: word(),
			section: word(),
			sort: oneOf(BOOK_SORTS, "given"),
			state: oneOf(["", ...BOOK_STATES], ""),
		},
		{
			linkedBy: ["item"],
			notKept: inProfile ? ["quality", "section", "state"] : [],
		}
	);
}

export interface BookQuery {
	quality: string;
	search: string;
	/** The key of a section, "" for all. */
	section: string;
	sort: BookSort;
	state: BookState | "";
}

/** Whether anything besides the order is asked for. */
export const isBookFiltered = (query: BookQuery): boolean =>
	Boolean(query.search.trim() || query.quality || query.section || query.state);

const inState = (item: CollectionItem, state: BookQuery["state"]): boolean => {
	if (state === "") {
		return true;
	}
	return state === "available"
		? item.available
		: item.owned === (state === "owned");
};

const NO_PICKS: ReadonlySet<string> = new Set();

/** The items that pass, in order: the item picker's own search and sort. */
export const bookItems = (
	items: readonly CollectionItem[],
	{ quality, search, sort, state }: BookQuery
): CollectionItem[] =>
	pickerResults(
		items
			.filter((item) => inState(item, state))
			.map((item) => ({
				id: item.itemId,
				image: item.image,
				item,
				name: item.name,
				quality: item.quality,
			})),
		{ ...EMPTY_QUERY, quality, search, sort },
		NO_PICKS
	).map(({ item }) => item);

const inSection = (key: string, wanted: string): boolean =>
	wanted === "" || wanted === key;

/** Each section with the items that pass, without the ones left empty. */
export const bookSections = (
	sections: readonly CollectionSection[],
	query: BookQuery
): { items: CollectionItem[]; section: CollectionSection }[] =>
	sections
		.filter(({ key }) => inSection(key, query.section))
		.map((section) => ({ items: bookItems(section.items, query), section }))
		.filter(({ items }) => items.length > 0);

/** The kept weapons that pass; they are neither slotted nor missing. */
export const bookWeapons = (
	weapons: readonly CollectionItem[],
	query: BookQuery
): CollectionItem[] =>
	query.state === "" && inSection(WEAPONS_SECTION, query.section)
		? bookItems(weapons, query)
		: [];

/** The rarities in the book and how many items have each. */
export const bookQualities = (
	sections: readonly CollectionSection[]
): Facet[] =>
	pickerFacets(
		sections.flatMap(({ items }) =>
			items.map(({ image, itemId, name, quality }) => ({
				id: itemId,
				image,
				name,
				quality,
			}))
		)
	).qualities;
