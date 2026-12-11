// The filters of the news manager, as they sit in the address bar. `state`,
// `q`, `sort` and `pinned` belong to the open view and are reset when the
// view changes; an empty `sort` means the default order of that list.
import type {
	StaffNewsSort,
	StaffPostKind,
	StaffPostSort,
} from "@hype/contracts/staff-events-news";
import {
	STAFF_NEWS_SORTS,
	STAFF_POST_SORTS,
} from "@hype/contracts/staff-events-news";

export type NewsView = "game" | StaffPostKind;

export const NEWS_FILTER_DEFAULTS = {
	page: "1",
	pinned: "",
	q: "",
	sort: "",
	state: "",
	view: "game",
};
export type NewsFilters = typeof NEWS_FILTER_DEFAULTS;
export type SetNewsFilters = (patch: Partial<NewsFilters>) => void;

/** What a view starts with (everything but the view itself). */
export const VIEW_RESET = { page: "1", pinned: "", q: "", sort: "", state: "" };

export const NEWS_SORT_OPTIONS: { label: string; value: StaffNewsSort }[] = [
	{ label: "Ends soonest", value: "ending" },
	{ label: "Starts soonest", value: "starting" },
	{ label: "Newest first", value: "newest" },
];

const POST_SORT_LABEL: Record<StaffPostSort, string> = {
	newest: "Newest first",
	oldest: "Oldest first",
	title: "Title A to Z",
	version: "Version, highest first",
	views: "Most viewed",
};

/** Orders of a posts list; only patch notes have a version to sort by. */
export function postSortOptions(
	kind: StaffPostKind
): { label: string; value: StaffPostSort }[] {
	return STAFF_POST_SORTS.filter(
		(sort) => kind === "patches" || sort !== "version"
	).map((value) => ({ label: POST_SORT_LABEL[value], value }));
}

/** The `sort` of the address as an in-game news order, or null (use the default). */
export const newsSortOf = (value: string): StaffNewsSort | null =>
	STAFF_NEWS_SORTS.find((sort) => sort === value) ?? null;

/** The `sort` of the address as a posts order; unknown or not for this kind = newest. */
export const postSortOf = (kind: StaffPostKind, value: string): StaffPostSort =>
	postSortOptions(kind).find((option) => option.value === value)?.value ??
	"newest";
