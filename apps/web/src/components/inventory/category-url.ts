// The inventory's view in the address bar (/inventory?category=Chest&q=hat), so
// it can be linked, and survives a reload and Back. Pure (bun-tested).
import { PRESENT_TYPE } from "@hype/contracts/gift-wrap";
import { INVENTORY_ITEM_TYPES } from "@hype/contracts/inventory-types";
import {
	filterBaseType,
	kindOfFilter,
	typeFilterOf,
} from "@hype/contracts/item-type-filter";
import { itemFilterType } from "@hype/contracts/item-type-names";
import { PET_GENDERS, type PetGender } from "@hype/contracts/pets/gender";
import { isShownItemType } from "@hype/contracts/shop-categories";
import { SITE_ITEM_TYPE } from "@hype/contracts/site-items";
import { BROKEN_FILTERS, type BrokenFilter } from "@hype/contracts/weapon-wear";

import { qualityKey } from "@/components/items/picker/model";

import { INVENTORY_FIRST_PAGE, INVENTORY_ORDERS } from "./constants";

/** Every item, the default view: no `category` in the address. */
export const ANY = "Any";

/** Everything worn on the site, right after "Any" (#1781). */
export const SITE_LOOK: string = SITE_ITEM_TYPE;

/**
 * Chests. On your own backpack this is where they are opened (#1335; until
 * then /arcade/chests, which redirects here).
 */
export const CHESTS = "Chest";

/**
 * The category chips: Site Look first, and on your own backpack Chests after
 * it; the presents, whatever is inside, after the types (#1778). `owned` are
 * the types the server counted: one the list does not know yet still gets its
 * chip, so no item is ever without a filter. A type that is not released yet
 * (pets, #1608) has one only then.
 */
export function inventoryCategories(
	isMine: boolean,
	owned: readonly string[] = []
): string[] {
	const first = isMine ? [ANY, SITE_LOOK, CHESTS] : [ANY, SITE_LOOK];
	const types = owned.map((value) => itemFilterType(filterBaseType(value)));
	const known = INVENTORY_ITEM_TYPES.filter(isShownItemType);
	return [...new Set([...first, ...known, PRESENT_TYPE, ...types])];
}

/** Names old links still use: Cosmetics was the looks' own list (#1781). */
const OLD_NAMES: Readonly<Record<string, string>> = {
	chests: CHESTS,
	cosmetics: SITE_LOOK,
	presents: PRESENT_TYPE,
};

/**
 * The category an address asks for ("Any" for none or one it cannot show):
 * a type, or one kind of it ("Site Look.hat", "Consumable.tool").
 */
export function categoryFromParam(
	param: string | null | undefined,
	isMine: boolean,
	owned?: readonly string[]
): string {
	const asked = param?.trim().toLowerCase();
	if (!(param && asked)) {
		return ANY;
	}
	// A link may use the name players read ("Title") or the stored one.
	const wanted = typeFilterOf(OLD_NAMES[asked] ?? param);
	if (kindOfFilter(wanted)) {
		return wanted;
	}
	const name = wanted.toLowerCase();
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
	/** In the collection book, not in it yet, or "" for both (#1619). */
	book: "" | "in" | "missing";
	/** Without broken weapons, only them, or "" for both (#1599). */
	broken: "" | BrokenFilter;
	/** Only the new items (#226). */
	fresh: boolean;
	/** Pets of one gender (#2017); "" for every item. */
	gender: "" | PetGender;
	/** One item, by id or number: where "Open in inventory" leads (#1619). */
	item: string;
	/** Kept weapons of one map, by its name (#1652); "" for all. */
	map: string;
	order: number;
	/** A rarity; "" for all. */
	quality: string;
	search: string;
	/** Only Shiny copies (#313). */
	shiny: boolean;
	/** Only what may be listed or traded. */
	tradable: boolean;
	/** Only copies with an Unusual effect (#1724). */
	unusual: boolean;
}

/** An item definition id, or the old numbers links still use. */
const ITEM_REF = /^(?:[a-f0-9]{24}|\d{1,9})$/i;

/** The longest map name the server is asked for. */
const MAP_MAX = 80;

const bookFilter = (param: string | null): GridFilters["book"] =>
	param === "in" || param === "missing" ? param : "";

const brokenFilter = (param: string | null): GridFilters["broken"] =>
	BROKEN_FILTERS.find((name) => name === param) ?? "";

const genderFilter = (param: string | null): GridFilters["gender"] =>
	PET_GENDERS.find((name) => name === param) ?? "";

/** What an address asks for; a sort the site does not know is the default. */
export function filtersFromParams(
	params: Pick<URLSearchParams, "get">
): GridFilters {
	const order = Number(params.get("sort"));
	const item = params.get("item") ?? "";
	return {
		book: bookFilter(params.get("book")),
		broken: brokenFilter(params.get("broken")),
		fresh: params.get("new") === "1",
		gender: genderFilter(params.get("gender")),
		item: ITEM_REF.test(item) ? item : "",
		map: (params.get("map") ?? "").trim().slice(0, MAP_MAX),
		order: INVENTORY_ORDERS.some(([value]) => value === order)
			? order
			: INVENTORY_FIRST_PAGE.order,
		quality: qualityKey(params.get("rarity") ?? ""),
		search: params.get("q") ?? "",
		shiny: params.get("shiny") === "1",
		tradable: params.get("tradable") === "1",
		unusual: params.get("unusual") === "1",
	};
}

const FILTERS = "rarity book broken gender map tradable unusual shiny";

/**
 * What the inventory keeps for the next visit (#1623). On a profile only the
 * sort: a filter you left on your own items would hide those of another
 * player (#3638).
 */
export const inventoryMemory = (inProfile: boolean) => ({
	choices: `sort ${FILTERS}`,
	name: inProfile ? "profile-inventory" : "inventory",
	notKept: inProfile ? FILTERS : "",
});

/** `now` with the sort and filters of a remembered address (#1623). */
export function rememberedFilters(href: string, now: GridFilters): GridFilters {
	const { fresh, item, search } = now;
	const kept = filtersFromParams(new URLSearchParams(href.split("?")[1]));
	return { ...kept, fresh, item, search };
}

/** `query` with the filters set, the defaults left out; the rest stays. */
export function withFilters(query: string, filters: GridFilters): string {
	return withParams(query, {
		book: filters.book || null,
		broken: filters.broken || null,
		gender: filters.gender || null,
		item: filters.item || null,
		map: filters.map || null,
		new: filters.fresh ? "1" : null,
		q: filters.search.trim() || null,
		rarity: filters.quality || null,
		shiny: filters.shiny ? "1" : null,
		sort:
			filters.order === INVENTORY_FIRST_PAGE.order
				? null
				: String(filters.order),
		tradable: filters.tradable ? "1" : null,
		unusual: filters.unusual ? "1" : null,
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
