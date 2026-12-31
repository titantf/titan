// A browse query's item search: its item filter, plus the defindexes, the
// skins, the wears and the unusual effect its words stand for. Names are
// looked up in the catalog (the same search the item picker uses) and the
// posts are then filtered by defindex, which every item path of the post
// collection is indexed on.

import { WEAR_NAMES, WEARS, type Wear } from "@hype/contracts/tf2-items/skin";
import type { ItemFilter } from "@hype/contracts/tf2-trading/item-spec";

import type { Catalog } from "../catalog/catalog";
import { searchText } from "../catalog/search-text";
import type { TradingDeps } from "../deps";
import { type ItemSearch, pickItemFilter } from "./spec-query";

type Words = Omit<ItemSearch, "filter">;

const NOT_LETTERS = /[^a-z]+/g;

/** "field-tested", "field tested" and "fieldtested" all name a wear. */
const WEAR_WORDS: readonly { pattern: RegExp; wear: Wear }[] = WEARS.map(
	(wear) => ({
		pattern: new RegExp(
			`(?<![a-z])${WEAR_NAMES[wear].toLowerCase().replace(NOT_LETTERS, "[^a-z]*")}(?![a-z])`,
			"i"
		),
		wear,
	})
);

/** The wears named in `q`, with what is left of it. */
function wearsInText(q: string): { rest: string; wears: Wear[] } {
	let rest = q;
	const wears: Wear[] = [];
	for (const { pattern, wear } of WEAR_WORDS) {
		if (pattern.test(rest)) {
			rest = rest.replace(pattern, " ");
			wears.push(wear);
		}
	}
	return { rest: rest.trim(), wears };
}

/**
 * Words that name a skin, with or without an item: "night owl" or "night owl
 * scattergun". Undefined when they name no skin.
 */
function readSkin(catalog: Catalog, q: string): Words | undefined {
	for (const { rest, skins } of catalog.skinsInText(q)) {
		if (!rest) {
			return { skins };
		}
		const defindexes = catalog.defindexesByName(rest);
		if (defindexes.length > 0) {
			return { defindexes, skins };
		}
	}
}

/**
 * What the words of a search stand for, wears aside. Items by that name come
 * first; words that name none are read as an effect or a skin with or without
 * an item, as in "burning flames team captain" or "hot night owl scattergun".
 */
function readName(catalog: Catalog, q: string): Words {
	const defindexes = catalog.defindexesByName(q);
	const isWarPaint = (defindex: number) =>
		catalog.item(defindex)?.kind === "warpaint";
	if (!defindexes.every(isWarPaint)) {
		return { defindexes };
	}
	const skin = readSkin(catalog, q);
	// A skin's name alone is every item in that skin, war paints included.
	const skinAlone = skin && !skin.defindexes ? skin : undefined;
	if (defindexes.length > 0) {
		return skinAlone ?? { defindexes };
	}
	const effect = catalog.effectsInText(q);
	if (effect && !effect.rest) {
		return { effects: effect.effects };
	}
	if (skinAlone) {
		return skinAlone;
	}
	return effect
		? { ...readName(catalog, effect.rest), effects: effect.effects }
		: (skin ?? { defindexes });
}

/** What the words of a search stand for, as in "factory new night owl". */
function readWords(catalog: Catalog, q: string): Words {
	const { rest, wears } = wearsInText(q);
	// "(Factory New)" is the wear alone: the signs around it name nothing.
	const named = wears.length > 0 ? searchText(rest) !== "" : rest !== "";
	return {
		...(named ? readName(catalog, rest) : {}),
		...(wears.length > 0 ? { wears } : {}),
	};
}

/** The values of the filter and of the words: both when both name one. */
function inBoth<T>(
	filter: readonly T[] | undefined,
	words: readonly T[] | undefined
): readonly T[] | undefined {
	return filter && words
		? filter.filter((value) => words.includes(value))
		: (filter ?? words);
}

/** The filter's value as a list; undefined when it has none. */
const listOf = <T>(value: T | undefined): readonly T[] | undefined =>
	value === undefined ? undefined : [value];

export async function resolveSearch(
	deps: TradingDeps,
	query: ItemFilter & { q?: string }
): Promise<ItemSearch> {
	const filter = pickItemFilter(query);
	if (!query.q && filter.effect === undefined) {
		return { filter };
	}
	const catalog = await deps.catalog();
	const words = query.q ? readWords(catalog, query.q) : {};
	const effects = inBoth(
		filter.effect === undefined
			? undefined
			: catalog.sameEffects(filter.effect),
		words.effects
	);
	const skins = inBoth(listOf(filter.skin), words.skins);
	const wears = inBoth(listOf(filter.wear), words.wears);
	return {
		...(words.defindexes ? { defindexes: words.defindexes } : {}),
		...(effects ? { effects } : {}),
		filter,
		...(skins ? { skins } : {}),
		...(wears ? { wears } : {}),
	};
}
