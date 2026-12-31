// The TF2 item catalog the board searches and validates against: weapons,
// cosmetics and trade goods from the TF2 asset pipeline's files (read by
// catalog-files.ts), and taunts, war paints, skins and unusual effects from
// the item data job's (look-files.ts), indexed by defindex and name.

import { type SkinChoice, sameWeapon } from "@hype/contracts/tf2-items/look";
import type { EffectKind } from "@hype/contracts/tf2-items/skin";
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

import {
	Tf2CatalogUnavailable,
	type Tf2JsonSource,
} from "../../catalog/json-source";
import {
	type CatalogFiles,
	effectKind,
	loadCatalogFiles,
	readEffects,
	readEquipment,
	readTradeGoods,
} from "./catalog-files";
import {
	type LookFiles,
	readLookFiles,
	readTaunts,
	readUnusuals,
	readWarPaints,
} from "./look-files";
import { searchText } from "./search-text";
import { indexSkins, type LegacySkin, type SkinsInText } from "./skin-index";

const DEFAULT_SEARCH_LIMIT = 20;
/** Items one name search of the board may stand for (the browse `q`). */
export const MAX_NAME_MATCHES = 300;

export interface Catalog {
	attributes: () => CatalogAttributes;
	/**
	 * The defindexes of every item whose name has all the words of `q`, at
	 * most MAX_NAME_MATCHES, best match first. The board's name search turns
	 * its words into these and filters posts by defindex, which is indexed.
	 */
	defindexesByName: (q: string) => number[];
	/** What an effect belongs to: hats, weapons or taunts. */
	effectKind: (id: number) => EffectKind;
	effectName: (id: number) => string | undefined;
	/**
	 * The effects of the longest effect name in `q`, with what is left of
	 * `q`: "burning flames captain" is Burning Flames and "captain".
	 */
	effectsInText: (
		q: string
	) => { effects: readonly number[]; rest: string } | undefined;
	item: (defindex: number) => CatalogItem | undefined;
	/** The weapon and skin of an older skin with a defindex of its own. */
	legacySkin: (defindex: number) => LegacySkin | undefined;
	/** Every effect with the same name and kind as this one, itself included. */
	sameEffects: (id: number) => readonly number[];
	search: (query: CatalogSearch) => CatalogItem[];
	/** The skins an item can have; undefined while no skin data is published. */
	skins: (defindex: number) => readonly SkinChoice[] | undefined;
	/** The ways to read `q` as a skin and something else, best first. */
	skinsInText: (q: string) => SkinsInText[];
}

/** Reads the catalog; the running server's reloads itself as the files change. */
export type CatalogProvider = () => Promise<Catalog>;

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

/** An effect id without a name of its own: "Particle 1" or nothing. */
const UNNAMED_EFFECT = /^(?:Particle \d+)?$/;

interface NamedEffect {
	ids: number[];
	kind: EffectKind;
	name: string;
	text: string;
}

/** The named effects, one entry per name and kind, longest name first. */
function namedEffects(
	names: ReadonlyMap<number, string>,
	kindOf: (id: number) => EffectKind
): NamedEffect[] {
	const byName = new Map<string, NamedEffect>();
	for (const [id, name] of names) {
		if (UNNAMED_EFFECT.test(name)) {
			continue;
		}
		const kind = kindOf(id);
		const key = `${kind}:${name}`;
		const known = byName.get(key);
		if (known) {
			known.ids.push(id);
		} else {
			byName.set(key, { ids: [id], kind, name, text: searchText(name) });
		}
	}
	return [...byName.values()].sort((a, b) => b.text.length - a.text.length);
}

/** Finds the longest effect name in `q`, as whole words. */
function findEffect(
	effects: readonly NamedEffect[],
	q: string
): { effects: readonly number[]; rest: string } | undefined {
	const text = ` ${searchText(q)} `;
	const found = effects.find(
		(effect) => effect.text !== "" && text.includes(` ${effect.text} `)
	);
	if (!found) {
		return;
	}
	return {
		// A hat's and a taunt's effect may share the name.
		effects: effects
			.filter((effect) => effect.text === found.text)
			.flatMap((effect) => effect.ids),
		rest: text.replace(` ${found.text} `, " ").trim(),
	};
}

/** Every item by defindex: equipment, trade goods, taunts and war paints. */
function readItems(
	files: CatalogFiles,
	{ skins, taunts }: Pick<LookFiles, "skins" | "taunts">
): Map<number, CatalogItem> {
	const items = readEquipment(files);
	const equipment = new Set(items.keys());
	for (const good of readTradeGoods(files)) {
		if (items.has(good.defindex)) {
			throw new Tf2CatalogUnavailable(
				`Defindex ${good.defindex} is both equipment and a trade good`
			);
		}
		items.set(good.defindex, good);
	}
	// A war paint is also a tool of the trade goods; its own entry says more.
	for (const item of [...readTaunts(taunts), ...readWarPaints(skins)]) {
		if (!equipment.has(item.defindex)) {
			items.set(item.defindex, item);
		}
	}
	return items;
}

/** The effects by id and by name, with what each belongs to. */
function readAllEffects(
	files: CatalogFiles,
	{ unusuals }: Pick<LookFiles, "unusuals">
) {
	const names = readEffects(files);
	if (!unusuals) {
		return {
			kindOf: effectKind,
			named: namedEffects(names, effectKind),
			names,
		};
	}
	const real = readUnusuals(unusuals);
	const kindOf = (id: number) => real.get(id)?.kind ?? effectKind(id);
	const realNames = new Map([...real].map(([id, { name }]) => [id, name]));
	return {
		kindOf,
		// Only effects an item can have are searched for and offered.
		named: namedEffects(realNames, kindOf),
		names: new Map([...names, ...realNames]),
	};
}

/** Builds the catalog from one read of its files. */
export function buildCatalog(files: CatalogFiles): Catalog {
	const looks = readLookFiles(files);
	const items = readItems(files, looks);
	const { kindOf, named: effects, names } = readAllEffects(files, looks);
	const skins = indexSkins(looks.skins);
	const sorted: Indexed[] = [...items.values()]
		.sort((a, b) => a.name.localeCompare(b.name))
		.map((item) => ({ item, text: searchText(item.name) }));

	// An older skin is picked as its weapon and a skin, not as a second weapon
	// of the same name; listings from before that are still found by name.
	const picked = sorted.filter(({ item }) => !skins.legacy(item.defindex));

	const attributes: CatalogAttributes = {
		effects: effects
			.map(({ ids, kind, name }) => ({ id: ids[0] ?? 0, kind, name }))
			.sort((a, b) => a.name.localeCompare(b.name)),
		killstreakTiers: KILLSTREAK_TIERS.filter((tier) => tier > 0).map(
			(tier) => ({ name: KILLSTREAK_NAMES[tier], tier })
		),
		paints: [...PAINTS],
		qualities: QUALITIES.map((name) => ({ id: QUALITY_IDS[name], name })),
	};

	function search(
		query: CatalogSearch,
		limit: number,
		entries: readonly Indexed[]
	): CatalogItem[] {
		const q = query.q ? searchText(query.q) : "";
		if (query.q && !q) {
			// No letter or digit an item's name could have, as in "帽子" or "???".
			return [];
		}
		const words = q ? q.split(" ") : [];
		const hits = entries.filter((entry) => matches(entry, query, words));
		if (q) {
			hits.sort((a, b) => rank(a.text, q) - rank(b.text, q));
		}
		return hits.slice(0, limit).map((hit) => hit.item);
	}

	/** The older skin on the copy of its weapon this catalog has. */
	function legacySkin(defindex: number): LegacySkin | undefined {
		const legacy = skins.legacy(defindex);
		if (!legacy) {
			return;
		}
		const copies = [legacy.weapon, ...sameWeapon(legacy.weapon)];
		const weapon = copies.find((known) => items.has(known));
		return weapon === undefined ? undefined : { ...legacy, weapon };
	}

	return {
		attributes: () => attributes,
		defindexesByName: (q) =>
			search({ q }, MAX_NAME_MATCHES, sorted).map((item) => item.defindex),
		effectKind: kindOf,
		effectName: (id) => names.get(id),
		effectsInText: (q) => findEffect(effects, q),
		item: (defindex) => items.get(defindex),
		legacySkin,
		sameEffects: (id) =>
			effects.find((effect) => effect.ids.includes(id))?.ids ?? [id],
		search: (query) =>
			search(query, query.limit ?? DEFAULT_SEARCH_LIMIT, picked),
		skins: (defindex) => {
			const item = items.get(defindex);
			return item && skins.of(item);
		},
		skinsInText: skins.readings,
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
