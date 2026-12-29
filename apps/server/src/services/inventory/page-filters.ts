// Which of a player's items an inventory page lists, and how many each filter
// would list (#1547). Works on the copies per definition that listInventory
// already counted, so a filter or its counts never read the database again.
import { PRESENT_TYPE } from "@hype/contracts/gift-wrap";
import type {
	InventoryFacet,
	InventoryFacets,
} from "@hype/contracts/inventory";
import { isKeepsakeItem } from "@hype/contracts/item-schema";
import { itemSearchMatcher } from "@hype/contracts/item-search";
import { isTaggableItemType } from "@hype/contracts/item-tags";
import {
	itemFilterKeys,
	typeFilterTest,
} from "@hype/contracts/item-type-filter";
import { ITEM_QUALITIES, normalizeQuality } from "@hype/contracts/items";
import type { PetGender } from "@hype/contracts/pets/gender";
import type { ShinyFilter } from "@hype/contracts/shiny";
import { isStrangeableItemType } from "@hype/contracts/strange-tools";
import type { BrokenFilter } from "@hype/contracts/weapon-wear";

import { moveBlockReason } from "../market/tradable";
import { staysWithOwner } from "../medals/locked";
import { type InventoryMode, isChestFunction, isSellable } from "./catalog";
import type { CatalogItem } from "./catalog-cache";
import { isPresentFilter } from "./present-view";
import { fitsShiny, fitsUnusual, type StackMarks } from "./unusual-stacks";

/**
 * The items a tool can be used on (#4639): a Naming or Description Tag, or the
 * tools of Strange items. The tool's own window lists them.
 */
export const TOOL_FILTERS = ["tag", "strange"] as const;
export type ToolFilter = (typeof TOOL_FILTERS)[number];

const TOOL_FITS: Record<ToolFilter, (type: string) => boolean> = {
	strange: isStrangeableItemType,
	tag: isTaggableItemType,
};

/** What the owner's collection book has, and what it has a place for (#1619). */
export interface OwnBook {
	collected: { has: (itemId: string) => boolean };
	holds: { has: (itemId: string) => boolean };
}

export interface PageFilters {
	/** In the collection book, or fit for it and not in it yet (`ownBook`). */
	book?: "in" | "missing";
	/** Weapons that broke in game (#1599): none, or only them (./copy-filters.ts). */
	broken?: BrokenFilter;
	/**
	 * An item type, by its stored or its player-facing name, or one kind of site
	 * look (@hype/contracts/item-type-filter); "Any" for all.
	 */
	category?: string;
	/** Pets of one gender only (#2017; ./gender-filter.ts). */
	gender?: PetGender;
	/** Copies of one item only: its id or its legacy number. */
	item?: string;
	/** Kept weapons of one map, by its readable name (#1652; ./kept-maps.ts). */
	map?: string;
	mode: InventoryMode;
	/** The owner's book; without it nothing is filtered or counted by it. */
	ownBook?: OwnBook | null;
	quality?: string;
	search?: string;
	/** Shiny copies (#313): only them, or none of them. */
	shiny?: ShinyFilter;
	/** Only what this tool can be used on. */
	tool?: ToolFilter;
	/** Only what may be listed or traded on the Marketplace. */
	tradable?: boolean;
	/** Unusual copies (#1724): "any", "none" or one effect's id. */
	unusual?: string;
}

/** A stack of copies, with what tells it from the plain ones. */
interface Owned extends StackMarks {
	count: number;
	item: CatalogItem;
	/** Presents their owner wrapped (./wrapped-stacks.ts): what is inside is `item`. */
	wrapped?: object;
}

/**
 * Medals, bounty heads and Flair earned by play stay with their owner, and so
 * does an item whose switches allow neither a trade nor a sale (#530).
 */
const isTradable = (item: CatalogItem): boolean =>
	!staysWithOwner(item) &&
	(moveBlockReason(item, "trade") === null ||
		moveBlockReason(item, "market") === null);

/** The quality's name as players read it, whatever its case in the catalogue. */
const qualityOf = (quality: string): string =>
	normalizeQuality(quality) ?? quality.trim();

const isItem = (item: CatalogItem, ref: string): boolean =>
	item.id === ref.toLowerCase() || String(item.legacyId ?? "") === ref;

/**
 * The item as the type filter sees it. The chests are stored as
 * "Miscellaneous", and players look for them under Chest (#1077).
 */
const asListed = (item: CatalogItem): CatalogItem =>
	isChestFunction(item.function ?? "") ? { ...item, type: "Chest" } : item;

/** Which half of the book filter an item is in; null for neither. */
function bookSide(
	item: CatalogItem,
	book: OwnBook | null | undefined
): "in" | "missing" | null {
	if (!book) {
		return null;
	}
	if (book.collected.has(item.id)) {
		return "in";
	}
	return book.holds.has(item.id) ? "missing" : null;
}

/** One test per filter, and `base` for the mode, the search and one item. */
function filterTests(filters: PageFilters) {
	const { category } = filters;
	const fitsType = typeFilterTest(category === "Any" ? null : category);
	const presents = isPresentFilter(filters);
	const quality = filters.quality ? qualityOf(filters.quality) : null;
	const found = itemSearchMatcher(filters.search);
	const deleting = filters.mode === "delete";
	const selling = filters.mode === "sell";
	const { book, item: only, ownBook, tool } = filters;
	return {
		base: (item: CatalogItem) =>
			// Quick sell lists what the shop buys back, quick delete items with a
			// price. Keepsakes are never sold back or deleted (#1469, #2019).
			(!selling || isSellable(item)) &&
			(!deleting || (item.price > 0 && !isKeepsakeItem(item))) &&
			(!only || isItem(item, only)) &&
			(!tool || TOOL_FITS[tool](item.type)) &&
			found(item.searchName),
		book: (item: CatalogItem) => !book || bookSide(item, ownBook) === book,
		quality: (item: CatalogItem) =>
			quality === null || qualityOf(item.quality) === quality,
		shiny: ({ shiny }: Owned) => fitsShiny(shiny, filters.shiny),
		tradable: (item: CatalogItem) => !filters.tradable || isTradable(item),
		type: ({ item, wrapped }: Owned) =>
			presents ? Boolean(wrapped) : fitsType(asListed(item)),
		unusual: ({ effect }: Owned) => fitsUnusual(effect, filters.unusual),
	};
}

/** The owned definitions the page lists. */
export function pageDefs<T extends Owned>(
	owned: readonly T[],
	filters: PageFilters
): T[] {
	const tests = filterTests(filters);
	return owned.filter(
		(def) =>
			tests.unusual(def) &&
			tests.shiny(def) &&
			tests.type(def) &&
			tests.quality(def.item) &&
			tests.tradable(def.item) &&
			tests.book(def.item) &&
			tests.base(def.item)
	);
}

const add = (counts: Map<string, number>, value: string, n: number) =>
	counts.set(value, (counts.get(value) ?? 0) + n);

const facetsOf = (counts: Map<string, number>): InventoryFacet[] =>
	[...counts].map(([value, count]) => ({ count, value }));

const rarity = (quality: string): number =>
	(ITEM_QUALITIES as readonly string[]).indexOf(quality);

type Tests = ReturnType<typeof filterTests>;

/** The filters that keep a definition out of the page. */
const failedFilters = (tests: Tests, def: Owned): string[] =>
	[
		tests.type(def) ? null : "type",
		tests.quality(def.item) ? null : "quality",
		tests.book(def.item) ? null : "book",
		tests.tradable(def.item) ? null : "tradable",
		tests.unusual(def) ? null : "unusual",
		tests.shiny(def) ? null : "shiny",
	].filter((name) => name !== null);

/** The rows counted so far for each choice of each filter. */
const newTally = () => ({
	book: { in: 0, missing: 0 },
	locked: 0,
	qualities: new Map<string, number>(),
	shiny: 0,
	tradable: 0,
	types: new Map<string, number>(),
	unusual: 0,
	wrapped: 0,
});

/** Counts one definition's rows for the choices that would list it. */
function tallyDef(
	tally: ReturnType<typeof newTally>,
	{ effect, item, shiny, wrapped }: Owned,
	rows: number,
	side: ReturnType<typeof bookSide>,
	/** Listed when only this one filter is changed. */
	fits: (filter: string) => boolean
): void {
	if (fits("type")) {
		for (const key of itemFilterKeys(asListed(item))) {
			add(tally.types, key, rows);
		}
		// A present is listed under its own filter as well (#1778).
		if (wrapped) {
			add(tally.types, PRESENT_TYPE, rows);
			tally.wrapped += rows;
		}
	}
	if (fits("quality")) {
		add(tally.qualities, qualityOf(item.quality), rows);
	}
	if (side && fits("book")) {
		tally.book[side] += rows;
	}
	if (fits("tradable")) {
		tally[isTradable(item) ? "tradable" : "locked"] += rows;
	}
	if (effect && fits("unusual")) {
		tally.unusual += rows;
	}
	if (shiny && fits("shiny")) {
		tally.shiny += rows;
	}
}

/**
 * How many rows each choice of a filter would list, with the other filters as
 * they are: what the grid shows after a click on that choice.
 */
export function pageFacets(
	owned: readonly Owned[],
	filters: PageFilters,
	/** Presents from others the page shows, or would without a type filter. */
	presents = 0
): InventoryFacets {
	const tests = filterTests(filters);
	const tally = newTally();
	if (presents > 0) {
		add(tally.types, PRESENT_TYPE, presents);
	}
	for (const def of owned.filter(({ item }) => tests.base(item))) {
		// Grouped, a definition is one row, and one more for each effect and the Shiny ones.
		const rows = filters.mode === "group" ? 1 : def.count;
		const failed = failedFilters(tests, def);
		tallyDef(tally, def, rows, bookSide(def.item, filters.ownBook), (filter) =>
			failed.every((name) => name === filter)
		);
	}
	return {
		...(filters.ownBook ? { book: tally.book } : {}),
		locked: tally.locked,
		qualities: facetsOf(tally.qualities).sort(
			(a, b) =>
				rarity(b.value) - rarity(a.value) || a.value.localeCompare(b.value)
		),
		...(tally.shiny > 0 ? { shiny: tally.shiny } : {}),
		tradable: tally.tradable,
		types: facetsOf(tally.types),
		...(tally.unusual > 0 ? { unusual: tally.unusual } : {}),
		...(tally.wrapped > 0 ? { wrapped: tally.wrapped } : {}),
	};
}
