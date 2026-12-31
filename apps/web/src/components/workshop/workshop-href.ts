import type { Route } from "next";

import { WORKSHOP_PAGES } from "@/config/workshop-pages";

/** The filters an address of the list stands for: `workshopHref` backwards. */
export function workshopFiltersOf(url: URL): URLSearchParams {
	const filters = new URLSearchParams(url.search);
	if (url.pathname === WORKSHOP_PAGES.mine.path) {
		filters.set("scope", "mine");
	}
	return filters;
}

/**
 * The address of the submissions list with these filters. "By me" alone is a
 * page of its own; beside another scope (By others, My favourites) it stays a
 * filter of /workshop.
 */
export function workshopHref(filters: URLSearchParams): Route {
	const query = new URLSearchParams(filters);
	const mine = query.get("scope") === "mine";
	if (mine) {
		query.delete("scope");
	}
	const { path } = mine ? WORKSHOP_PAGES.mine : WORKSHOP_PAGES.all;
	const rest = query.toString();
	return (rest ? `${path}?${rest}` : path) as Route;
}
