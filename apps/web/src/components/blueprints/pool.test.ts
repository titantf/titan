import { describe, expect, test } from "bun:test";

import {
	chanceRows,
	formatChance,
	poolChanceTenths,
	poolFor,
	rollPool,
} from "./pool";
import { ITEMS, SAMPLE_BLUEPRINTS } from "./sample-blueprints";
import { seededRoll } from "./sample-state";

const sum = (values: number[]) => values.reduce((total, n) => total + n, 0);

describe("pool chances", () => {
	test("always sum to exactly 100%", () => {
		for (const weights of [
			[1, 1, 1],
			[1, 1, 1, 1, 1, 1],
			[22, 22, 18, 18, 10, 6, 4],
			[1, 2, 4, 8, 16, 32, 64],
			[0.3, 0.3, 0.4],
			[7],
			new Array(13).fill(1),
		]) {
			expect(sum(poolChanceTenths(weights))).toBe(1000);
		}
	});

	test("thirds are 33.4, 33.3, 33.3", () => {
		expect(poolChanceTenths([1, 1, 1])).toEqual([334, 333, 333]);
	});

	test("a weight of 0 or less never gets the rounding leftover", () => {
		expect(poolChanceTenths([1, 0, 1, -5, 1])).toEqual([334, 0, 333, 0, 333]);
	});

	test("an empty or all-zero pool is all 0", () => {
		expect(poolChanceTenths([])).toEqual([]);
		expect(poolChanceTenths([0, 0])).toEqual([0, 0]);
	});

	test("every sample pool sums to 100%", () => {
		const pools = SAMPLE_BLUEPRINTS.flatMap((b) =>
			b.output.kind === "pool" ? [b.output] : []
		);
		expect(pools.length).toBeGreaterThan(3);
		for (const pool of pools) {
			expect(sum(chanceRows(pool.entries).map((row) => row.tenths))).toBe(1000);
			expect(pool.entries.every((e) => e.item.quality === pool.quality)).toBe(
				true
			);
		}
	});

	test("formatting", () => {
		expect(formatChance(125)).toBe("12.5%");
		expect(formatChance(250)).toBe("25%");
		expect(formatChance(1000)).toBe("100%");
		expect(formatChance(0)).toBe("0%");
	});

	test("rows are sorted, the likeliest first", () => {
		const rows = chanceRows([
			{ item: ITEMS.blade, weight: 1 },
			{ item: ITEMS.crown, weight: 3 },
		]);
		expect(rows.map((row) => [row.item.name, row.tenths])).toEqual([
			[ITEMS.crown.name, 750],
			[ITEMS.blade.name, 250],
		]);
	});
});

describe("re-roll pools", () => {
	const reroll = SAMPLE_BLUEPRINTS.find((b) => b.id === "reroll-rare-trail");
	const output = reroll?.output;
	if (output?.kind !== "pool") {
		throw new Error("sample blueprints changed");
	}

	test("the item that went in cannot come out", () => {
		const left = poolFor(output, [ITEMS.blade, ITEMS.dust]);
		expect(left).toHaveLength(output.entries.length - 1);
		expect(left.some((e) => e.item.itemId === ITEMS.blade.itemId)).toBe(false);
		expect(sum(chanceRows(left).map((row) => row.tenths))).toBe(1000);
	});

	test("before anything is picked the whole pool shows", () => {
		expect(poolFor(output)).toHaveLength(output.entries.length);
	});

	test("a normal pool ignores the inputs", () => {
		expect(poolFor({ ...output, noRepeat: false }, [ITEMS.blade])).toHaveLength(
			output.entries.length
		);
	});
});

describe("the sample roll", () => {
	const entries = [
		{ item: ITEMS.blade, weight: 1 },
		{ item: ITEMS.crown, weight: 0 },
		{ item: ITEMS.dna, weight: 3 },
	];

	test("lands by weight and never on a zero weight", () => {
		expect(rollPool(entries, 0)?.item).toBe(ITEMS.blade);
		expect(rollPool(entries, 0.24)?.item).toBe(ITEMS.blade);
		expect(rollPool(entries, 0.25)?.item).toBe(ITEMS.dna);
		expect(rollPool(entries, 0.999)?.item).toBe(ITEMS.dna);
		expect(rollPool(entries, 1)?.item).toBe(ITEMS.dna);
		expect(rollPool([], 0.5)).toBeNull();
	});

	test("the seeded generator stays in [0, 1) and repeats", () => {
		for (let seed = 0; seed < 200; seed += 1) {
			const roll = seededRoll(seed);
			expect(roll).toBeGreaterThanOrEqual(0);
			expect(roll).toBeLessThan(1);
			expect(seededRoll(seed)).toBe(roll);
		}
	});
});
