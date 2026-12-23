// The view of the inventory grid: what it asks the server for, page by page.
import type { GridFilters } from "./category-url";
import { INVENTORY_FIRST_PAGE } from "./constants";
import type { InventoryMode, InventoryPage } from "./types";

/** What the grid shows: part of the query key, and what the server is asked. */
export interface GridView extends GridFilters {
	category: string;
	mode: InventoryMode;
}

/** True when a search or a filter besides the category is on. */
export const isNarrowed = (view: GridView) =>
	Boolean(view.search || view.fresh || view.quality || view.tradable);

/** The view the server page already fetched (see `initialPage`). */
export const isFirstView = (view: GridView) =>
	view.category === INVENTORY_FIRST_PAGE.category &&
	view.order === INVENTORY_FIRST_PAGE.order &&
	!isNarrowed(view);

export const pageParams = (view: GridView, page: number) => ({
	category: view.category,
	limit: INVENTORY_FIRST_PAGE.limit,
	mode: view.mode,
	order: view.order,
	page,
	quality: view.quality || undefined,
	search: view.search || undefined,
	tradable: view.tradable ? 1 : undefined,
	unseen: view.fresh ? 1 : undefined,
});

export const nextPageOf = (last: InventoryPage) =>
	last.page < last.pages ? last.page + 1 : undefined;
