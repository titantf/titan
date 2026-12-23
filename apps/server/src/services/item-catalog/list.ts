// The item catalog's search, filters, sort and facets over the whole list of
// definitions in memory (a few thousand at most). Pure: no database.
import type {
	CatalogFacets,
	CatalogItem,
	CatalogQuery,
} from "@hype/contracts/item-catalog-schemas";
import {
	itemFilterType,
	itemTypeName,
	itemTypeSearchTexts,
} from "@hype/contracts/item-type-names";
import { ITEM_QUALITIES } from "@hype/contracts/items";

/** A catalog item with the keys the list sorts and searches by. */
export interface CatalogEntry {
	/** Creation time in ms (0 when unknown). */
	createdAt: number;
	item: CatalogItem;
	/** Lower-case "quality name type" for the search. */
	text: string;
}

/** The old site's "no item" entry (item 0, "None"): a value, not an item. */
const NO_ITEM_TYPE = "None";

/**
 * Whether a definition is an item anybody can see: it has a name (old
 * documents may lack the field the type promises) and is not the old site's
 * "no item" entry.
 */
export const isCatalogItem = (doc: {
	name?: string | null;
	type?: string | null;
}): boolean => (doc.name || "").trim() !== "" && doc.type !== NO_ITEM_TYPE;

/**
 * Whether a definition belongs in the catalog: a retired item stays while
 * somebody still holds one (a retired collectible), and leaves once nobody
 * does (a withdrawn or staff test item, as items are never deleted).
 */
export function shownInCatalog(
	id: string,
	retired: boolean,
	heldRetired: ReadonlySet<string>
): boolean {
	return !retired || heldRetired.has(id);
}

export function catalogEntry(
	item: CatalogItem,
	createdAt: Date | null | undefined
): CatalogEntry {
	return {
		createdAt: createdAt ? new Date(createdAt).getTime() || 0 : 0,
		item,
		text: `${item.quality} ${item.name} ${item.type} ${itemTypeName(item.type)}`.toLowerCase(),
	};
}

const QUALITY_RANK = new Map<string, number>(
	ITEM_QUALITIES.map((quality, index) => [quality, index])
);
const rank = (quality: string) => QUALITY_RANK.get(quality) ?? -1;

type Compare = (a: CatalogEntry, b: CatalogEntry) => number;

const byName: Compare = (a, b) =>
	a.item.name.localeCompare(b.item.name, "en", { sensitivity: "base" }) ||
	a.item.id.localeCompare(b.item.id);
const byNewest: Compare = (a, b) =>
	b.createdAt - a.createdAt ||
	(b.item.legacyId ?? 0) - (a.item.legacyId ?? 0) ||
	b.item.id.localeCompare(a.item.id);
/** Items without a price sort after every priced one, either way. */
const byPrice =
	(dir: 1 | -1): Compare =>
	(a, b) => {
		const pa = a.item.salePrice;
		const pb = b.item.salePrice;
		if (pa > 0 !== pb > 0) {
			return pa > 0 ? -1 : 1;
		}
		return (pa - pb) * dir || byName(a, b);
	};

const ORDERS: Record<CatalogQuery["order"], Compare> = {
	name: byName,
	newest: byNewest,
	oldest: (a, b) => byNewest(b, a),
	price: byPrice(-1),
	"price-asc": byPrice(1),
	rarity: (a, b) => rank(b.item.quality) - rank(a.item.quality) || byName(a, b),
	"rarity-asc": (a, b) =>
		rank(a.item.quality) - rank(b.item.quality) || byName(a, b),
};

/** The entries `query` matches, in its order (every page, unsliced). */
export function filterCatalog(
	entries: readonly CatalogEntry[],
	query: Omit<CatalogQuery, "limit" | "page">
): CatalogEntry[] {
	const texts = query.search.trim()
		? itemTypeSearchTexts(query.search.trim()).map((t) => t.toLowerCase())
		: [];
	const type = query.type ? itemFilterType(query.type) : "";
	const out = entries.filter(({ item, text }) => {
		if (type && itemFilterType(item.type) !== type) {
			return false;
		}
		if (query.quality && item.quality !== query.quality) {
			return false;
		}
		if (query.source && !item.sources.includes(query.source)) {
			return false;
		}
		if (query.season && item.season !== query.season) {
			return false;
		}
		if (query.tradable && item.tradable !== (query.tradable === "yes")) {
			return false;
		}
		return texts.length === 0 || texts.some((t) => text.includes(t));
	});
	return out.sort(ORDERS[query.order]);
}

/** The types, rarities and seasons some item has, in display order. */
export function catalogFacets(entries: readonly CatalogEntry[]): CatalogFacets {
	const types = new Set<string>();
	const qualities = new Set<string>();
	const seasons = new Set<string>();
	for (const { item } of entries) {
		if (item.type) {
			types.add(itemFilterType(item.type));
		}
		qualities.add(item.quality);
		if (item.season) {
			seasons.add(item.season);
		}
	}
	return {
		qualities: [...qualities].sort(
			(a, b) => rank(a) - rank(b) || a.localeCompare(b)
		),
		seasons: [...seasons].sort(),
		types: [...types].sort((a, b) =>
			itemTypeName(a).localeCompare(itemTypeName(b))
		),
	};
}
