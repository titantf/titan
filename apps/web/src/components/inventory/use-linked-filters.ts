import { useState } from "react";

import { filtersFromParams, type GridFilters } from "./category-url";

/**
 * What a link asks for that the open inventory does not show yet: one item, or
 * all that is new. Null for an address the page wrote itself.
 */
export function linkedFilters(
	params: Pick<URLSearchParams, "get">,
	now: Pick<GridFilters, "fresh" | "item">
): GridFilters | null {
	const asked = filtersFromParams(params);
	const item = asked.item !== "" && asked.item !== now.item;
	return item || (asked.fresh && !now.fresh) ? asked : null;
}

/**
 * Follows "Show in inventory", a notification or an item link in the chat while
 * the inventory is open already (#4652). The page stays mounted then, and
 * without this it put its own filters back in the address.
 */
export function useLinkedFilters(
	params: Pick<URLSearchParams, "get">,
	now: Pick<GridFilters, "fresh" | "item">,
	onLink: (asked: GridFilters) => void
) {
	// Only these two: the search is behind what the player types.
	const link = `${params.get("item") ?? ""} ${params.get("new") ?? ""}`;
	const [followed, setFollowed] = useState(link);
	if (link !== followed) {
		setFollowed(link);
		const asked = linkedFilters(params, now);
		if (asked) {
			onLink(asked);
		}
	}
}
