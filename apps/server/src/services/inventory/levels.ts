// Item levels (TF2 style): an item definition carries a level range
// (StoreItem.minLevel..maxLevel) and every copy gets its own level, rolled
// once by the server when the copy is granted. Clients never send a level.
import type { ItemLevelRange } from "@hype/contracts/item-schema";
import { itemLevelRange } from "@hype/contracts/item-schema";
import { StoreItemModel } from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";

import type { ClientSession, Id } from "./items";

export interface LevelDef {
	maxLevel?: number | null;
	minLevel?: number | null;
}

/** One level in the range (crypto RNG, both ends included). */
export function rollLevelIn(
	range: ItemLevelRange,
	rng: (min: number, maxExclusive: number) => number = randomInt
): number {
	return range.min === range.max ? range.min : rng(range.min, range.max + 1);
}

/** A level for one new copy of `def`, or undefined when it has no level. */
export function rollItemLevel(
	def: LevelDef | null | undefined,
	rng?: (min: number, maxExclusive: number) => number
): number | undefined {
	const range = def ? itemLevelRange(def) : null;
	return range ? rollLevelIn(range, rng) : undefined;
}

/** The level range of a definition by id (one indexed read). */
export async function levelDefOf(
	itemId: Id,
	session?: ClientSession
): Promise<LevelDef | null> {
	return await StoreItemModel.findById(
		itemId,
		{ maxLevel: 1, minLevel: 1 },
		{ session }
	).lean<LevelDef>();
}

/** The level ranges of several definitions by id, keyed by the id string (one read). */
export async function levelDefsOf(
	itemIds: readonly Id[],
	session?: ClientSession
): Promise<Map<string, LevelDef>> {
	const ids = [...new Set(itemIds.map(String))];
	const defs = await StoreItemModel.find(
		{ _id: { $in: ids } },
		{ maxLevel: 1, minLevel: 1 },
		{ session }
	).lean<(LevelDef & { _id: unknown })[]>();
	return new Map(defs.map((def) => [String(def._id), def]));
}

/** A valid stored level (1..100), or undefined. Guards carried values. */
export function keptLevel(level: unknown): number | undefined {
	return typeof level === "number" &&
		Number.isInteger(level) &&
		level >= 1 &&
		level <= 100
		? level
		: undefined;
}
