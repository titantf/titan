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
		wished: "" | "yes";
	}>(
		`${inProfile ? "profile-" : ""}collection-${view}`,
		{
			quality: word(),
			section: word(),
			sort: oneOf(BOOK_SORTS, "given"),
			state: oneOf(["", ...BOOK_STATES], ""),
			wished: oneOf(["", "yes"], ""),
		},
		{
			linkedBy: ["item"],
			notKept: inProfile ? ["quality", "section", "state", "wished"] : [],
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
	/** The items on your wishlist, to show only those (#4987). */
	wished?: ReadonlySet<string> | null;
}

/** Whether anything besides the order is asked for. */
export const isBookFiltered = (query: BookQuery): boolean =>
	Boolean(
		query.search.trim() ||
			query.quality ||
			query.section ||
			query.state ||
			query.wished
	);

/**
 * Whether the kept "On my wishlist" has nothing left to show. Its chip is gone
 * by then, so a choice left on would hide the book at the next heart (#4987).
 * `count` is null while the wishlist is not read.
 */
export const isWishedOver = (
	wished: "" | "yes",
	count: number | null
): boolean => wished === "yes" && count === 0;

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
	{ quality, search, sort, state, wished }: BookQuery
): CollectionItem[] =>
	pickerResults(
		items
			.filter(
				(item) => inState(item, state) && (wished?.has(item.itemId) ?? true)
			)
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
	query.state === "" &&
	!query.wished &&
	inSection(WEAPONS_SECTION, query.section)
		? bookItems(weapons, query)
		: [];

/** Items in these sections, each once: one item can be in several (#3383). */
export const differentItems = (
	sections: readonly { items: readonly CollectionItem[] }[]
): CollectionItem[] => [
	...new Map(
		sections.flatMap(({ items }) =>
			items.map((item) => [item.itemId, item] as const)
		)
	).values(),
];

/** How many items each choice of "Show" has, as the page counts (#4679). */
export const bookStates = (
	sections: readonly CollectionSection[]
): Record<BookState, number> => {
	const items = differentItems(sections);
	const count = (state: BookState) =>
		items.filter((item) => inState(item, state)).length;
	return {
		available: count("available"),
		missing: count("missing"),
		owned: count("owned"),
	};
};

/** The rarities in the book and how many items have each. */
export const bookQualities = (
	sections: readonly CollectionSection[]
): Facet[] =>
	pickerFacets(
		differentItems(sections).map(({ image, itemId, name, quality }) => ({
			id: itemId,
			image,
			name,
			quality,
		}))
	).qualities;
