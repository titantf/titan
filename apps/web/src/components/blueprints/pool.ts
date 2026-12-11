// Pool outputs: the chance of every entry, and the pool that is left when
// the item that went in may not come back out.
import type { BlueprintOutput, CraftItemDef, PoolEntry } from "./types";

type PoolOutput = Extract<BlueprintOutput, { kind: "pool" }>;

/**
 * The chances of a pool in tenths of a percent, summing to exactly 1000
 * (largest remainder), so the page never shows 33.3 + 33.3 + 33.3 = 99.9 %.
 * A weight of 0 or less is a chance of 0. An empty or all-zero pool is all 0.
 */
export function poolChanceTenths(weights: readonly number[]): number[] {
	const clean = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
	const total = clean.reduce((sum, w) => sum + w, 0);
	if (total <= 0) {
		return clean.map(() => 0);
	}
	const exact = clean.map((w) => (w / total) * 1000);
	const shares = exact.map(Math.floor);
	let left = 1000 - shares.reduce((sum, n) => sum + n, 0);
	const order = exact
		.map((value, index) => ({ index, rest: value - Math.floor(value) }))
		.filter(({ index }) => (clean[index] ?? 0) > 0)
		.sort((a, b) => b.rest - a.rest || a.index - b.index);
	for (const { index } of order) {
		if (left <= 0) {
			break;
		}
		shares[index] = (shares[index] ?? 0) + 1;
		left -= 1;
	}
	return shares;
}

/** 125 → "12.5%", 250 → "25%". */
export const formatChance = (tenths: number): string =>
	`${tenths % 10 === 0 ? tenths / 10 : (tenths / 10).toFixed(1)}%`;

/**
 * The entries that can come out for these inputs. A re-roll (`noRepeat`)
 * drops the items that went in, unless that would leave nothing.
 */
export function poolFor(
	output: PoolOutput,
	inputs: readonly CraftItemDef[] = []
): PoolEntry[] {
	if (!output.noRepeat) {
		return output.entries;
	}
	const put = new Set(inputs.map((item) => item.itemId));
	const rest = output.entries.filter((entry) => !put.has(entry.item.itemId));
	return rest.length > 0 ? rest : output.entries;
}

export interface ChanceRow {
	item: CraftItemDef;
	/** Tenths of a percent. */
	tenths: number;
}

/** The pool with its chances, the likeliest first (ties keep pool order). */
export function chanceRows(entries: readonly PoolEntry[]): ChanceRow[] {
	const tenths = poolChanceTenths(entries.map((entry) => entry.weight));
	return entries
		.map((entry, index) => ({
			index,
			item: entry.item,
			tenths: tenths[index] ?? 0,
		}))
		.sort((a, b) => b.tenths - a.tenths || a.index - b.index)
		.map(({ item, tenths: t }) => ({ item, tenths: t }));
}

/**
 * The entry a roll lands on, for `roll` in [0, 1). Sample data only: the
 * real roll happens on the server, with a secure random source, inside the
 * craft transaction.
 */
export function rollPool(
	entries: readonly PoolEntry[],
	roll: number
): PoolEntry | null {
	const live = entries.filter((entry) => entry.weight > 0);
	const total = live.reduce((sum, entry) => sum + entry.weight, 0);
	let mark = Math.min(Math.max(roll, 0), 0.999_999) * total;
	for (const entry of live) {
		mark -= entry.weight;
		if (mark < 0) {
			return entry;
		}
	}
	return live.at(-1) ?? null;
}
