// The TF2 item catalog the board searches and validates against: weapons,
// cosmetics and trade goods from the TF2 asset pipeline's files (read by
// catalog-files.ts), indexed by defindex and name.

import {
	KILLSTREAK_NAMES,
	KILLSTREAK_TIERS,
	QUALITIES,
	QUALITY_IDS,
} from "@hype/contracts/tf2-trading/item-spec";
import type {
	CatalogAttributes,
	CatalogItem,
	CatalogSearch,
} from "@hype/contracts/tf2-trading/items";
import { PAINTS } from "@hype/contracts/tf2-trading/paints";
import type { Tf2JsonSource } from "../../catalog/json-source";
import { Tf2CatalogUnavailable } from "../../catalog/json-source";
import type { CatalogFiles } from "./catalog-files";
import {
	loadCatalogFiles,
	readEffects,
	readEquipment,
	readTradeGoods,
} from "./catalog-files";

const DEFAULT_SEARCH_LIMIT = 20;
/** Items one name search of the board may stand for (the browse `q`). */
export const MAX_NAME_MATCHES = 100;

export interface Catalog {
	attributes: () => CatalogAttributes;
	/**
	 * The defindexes of every item whose name has all the words of `q`, at
	 * most MAX_NAME_MATCHES, best match first. The board's name search turns
	 * its words into these and filters posts by defindex, which is indexed.
	 */
	defindexesByName: (q: string) => number[];
	effectName: (id: number) => string | undefined;
	item: (defindex: number) => CatalogItem | undefined;
	search: (query: CatalogSearch) => CatalogItem[];
}

/** Reads the catalog; the running server's reloads itself as the files change. */
export type CatalogProvider = () => Promise<Catalog>;

const PUNCTUATION = /[^a-z0-9 ]+/gu;
const SPACES = / +/gu;

/** Lower case without punctuation, so "bills hat" finds "Bill's Hat". */
function searchText(text: string): string {
	return text
		.toLowerCase()
		.replace(PUNCTUATION, "")
		.replace(SPACES, " ")
		.trim();
}

/** Orders search hits: exact name, then name prefix, then the rest; A to Z within each. */
function rank(name: string, q: string): number {
	if (name === q) {
		return 0;
	}
	return name.startsWith(q) || name.startsWith(`the ${q}`) ? 1 : 2;
}

interface Indexed {
	item: CatalogItem;
	text: string;
}

function matches(
	{ item, text }: Indexed,
	query: CatalogSearch,
	words: readonly string[]
): boolean {
	return (
		(!query.class || item.classes.includes(query.class)) &&
		(!query.kind || item.kind === query.kind) &&
		(!query.slot || item.slot === query.slot) &&
		words.every((word) => text.includes(word))
	);
}

/** Builds the catalog from one read of its files. */
export function buildCatalog(files: CatalogFiles): Catalog {
	const items = readEquipment(files);
	const effectNames = readEffects(files);
	for (const good of readTradeGoods(files)) {
		if (items.has(good.defindex)) {
			throw new Tf2CatalogUnavailable(
				`Defindex ${good.defindex} is both equipment and a trade good`
			);
		}
		items.set(good.defindex, good);
	}
	const sorted: Indexed[] = [...items.values()]
		.sort((a, b) => a.name.localeCompare(b.name))
		.map((item) => ({ item, text: searchText(item.name) }));

	const attributes: CatalogAttributes = {
		effects: [...effectNames].map(([id, name]) => ({ id, name })),
		killstreakTiers: KILLSTREAK_TIERS.filter((tier) => tier > 0).map(
			(tier) => ({ name: KILLSTREAK_NAMES[tier], tier })
		),
		paints: [...PAINTS],
		qualities: QUALITIES.map((name) => ({ id: QUALITY_IDS[name], name })),
	};

	function search(query: CatalogSearch, limit: number): CatalogItem[] {
		const q = query.q ? searchText(query.q) : "";
		const words = q ? q.split(" ") : [];
		const hits = sorted.filter((entry) => matches(entry, query, words));
		if (q) {
			hits.sort((a, b) => rank(a.text, q) - rank(b.text, q));
		}
		return hits.slice(0, limit).map((hit) => hit.item);
	}

	return {
		attributes: () => attributes,
		defindexesByName: (q) =>
			search({ q }, MAX_NAME_MATCHES).map((item) => item.defindex),
		effectName: (id) => effectNames.get(id),
		item: (defindex) => items.get(defindex),
		search: (query) => search(query, query.limit ?? DEFAULT_SEARCH_LIMIT),
	};
}

/**
 * The catalog of a file source, rebuilt only when the source hands out a
 * newly read file (the source keeps each file for its own cache period).
 */
export function catalogFrom(source: Tf2JsonSource): CatalogProvider {
	let built: { catalog: Catalog; files: CatalogFiles } | undefined;
	return async () => {
		const files = await loadCatalogFiles(source);
		const current =
			built &&
			[...files].every(([name, value]) => built?.files.get(name) === value);
		if (!(built && current)) {
			built = { catalog: buildCatalog(files), files };
		}
		return built.catalog;
	};
}
