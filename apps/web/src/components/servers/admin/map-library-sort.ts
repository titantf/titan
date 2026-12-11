// The orders of the map library grid. The library is loaded whole, so the
// sorting is done here, not on the server.
import type { NewMapItem } from "../types";

export type LibrarySort = "newest" | "oldest" | "name";

export const LIBRARY_SORT_OPTIONS: { label: string; value: LibrarySort }[] = [
	{ label: "Newest first", value: "newest" },
	{ label: "Oldest first", value: "oldest" },
	{ label: "Name A to Z", value: "name" },
];

/** `sort` of the address bar; anything unknown is newest first. */
export const librarySortOf = (value: string): LibrarySort =>
	value === "oldest" || value === "name" ? value : "newest";

const time = (item: NewMapItem) => {
	const ms = item.addedAt ? new Date(item.addedAt).getTime() : Number.NaN;
	return Number.isNaN(ms) ? 0 : ms;
};

const byName = (a: NewMapItem, b: NewMapItem) =>
	a.map.localeCompare(b.map, "en", { numeric: true, sensitivity: "base" });

/**
 * A sorted copy. Maps added at the same moment (one paste) stay in name
 * order, so the grid does not shuffle between two looks.
 */
export function sortMaps(
	items: readonly NewMapItem[],
	sort: LibrarySort
): NewMapItem[] {
	const sorted = [...items];
	if (sort === "name") {
		return sorted.sort(byName);
	}
	const direction = sort === "oldest" ? 1 : -1;
	return sorted.sort((a, b) => direction * (time(a) - time(b)) || byName(a, b));
}
