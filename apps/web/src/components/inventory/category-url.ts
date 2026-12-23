// The inventory's view in the address bar (/inventory?category=Chest&q=hat), so
// it can be linked, and survives a reload and Back. Pure (bun-tested).
import { INVENTORY_ITEM_TYPES } from "@hype/contracts/inventory-types";
import { itemFilterType } from "@hype/contracts/item-type-names";

import { qualityKey } from "@/components/items/picker/model";

import { INVENTORY_FIRST_PAGE, INVENTORY_ORDERS } from "./constants";

/** Every item, the default view: no `category` in the address. */
export const ANY = "Any";

/** Profile cosmetics (Flair and the Wardrobe kinds); own backpack only. */
export const COSMETICS = "Cosmetics";

/**
 * Chests. On your own backpack this is where they are opened (#1335; until
 * then /arcade/chests, which redirects here).
 */
export const CHESTS = "Chest";

/**
 * The category chips: on your own backpack Cosmetics and Chests come first.
 * `owned` are the types the server counted: one the list does not know yet
 * still gets its chip, so no item is ever without a filter.
 */
export function inventoryCategories(
	isMine: boolean,
	owned: readonly string[] = []
): string[] {
	const types = [
		...new Set([...INVENTORY_ITEM_TYPES, ...owned.map(itemFilterType)]),
	];
	return isMine
		? [ANY, COSMETICS, CHESTS, ...types.filter((name) => name !== CHESTS)]
		: [ANY, ...types];
}

/** The category an address asks for ("Any" for none or one it cannot show). */
export function categoryFromParam(
	param: string | null | undefined,
	isMine: boolean,
	owned?: readonly string[]
): string {
	// A link may use the name players read ("Title") or the stored one.
	const wanted = param && itemFilterType(param).trim().toLowerCase();
	if (!wanted) {
		return ANY;
	}
	const name = wanted === "chests" ? "chest" : wanted;
	return (
		inventoryCategories(isMine, owned).find((c) => c.toLowerCase() === name) ??
		ANY
	);
}

/** `query` with the category set; the other parameters stay. */
export function withCategory(query: string, category: string): string {
	return withParams(query, { category: category === ANY ? null : category });
}

/** The grid's search, sort and filters, besides the category. */
export interface GridFilters {
	/** Only the new items (#226). */
	fresh: boolean;
	order: number;
	/** A rarity; "" for all. */
	quality: string;
	search: string;
	/** Only what may be listed or traded. */
	tradable: boolean;
}

/** What an address asks for; a sort the site does not know is the default. */
export function filtersFromParams(
	params: Pick<URLSearchParams, "get">
): GridFilters {
	const order = Number(params.get("sort"));
	return {
		fresh: params.get("new") === "1",
		order: INVENTORY_ORDERS.some(([value]) => value === order)
			? order
			: INVENTORY_FIRST_PAGE.order,
		quality: qualityKey(params.get("rarity") ?? ""),
		search: params.get("q") ?? "",
		tradable: params.get("tradable") === "1",
	};
}

/** `query` with the filters set, the defaults left out; the rest stays. */
export function withFilters(query: string, filters: GridFilters): string {
	return withParams(query, {
		new: filters.fresh ? "1" : null,
		q: filters.search.trim() || null,
		rarity: filters.quality || null,
		sort:
			filters.order === INVENTORY_FIRST_PAGE.order
				? null
				: String(filters.order),
		tradable: filters.tradable ? "1" : null,
	});
}

/** `query` with these parameters set, or taken out where they are null. */
function withParams(
	query: string,
	values: Record<string, string | null>
): string {
	const params = new URLSearchParams(query);
	for (const [name, value] of Object.entries(values)) {
		if (value === null) {
			params.delete(name);
		} else {
			params.set(name, value);
		}
	}
	const text = params.toString();
	return text ? `?${text}` : "";
}
