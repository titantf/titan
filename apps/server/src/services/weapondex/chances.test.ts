// The chances of the Weapondex (#4586) against the rules they come from.
import { describe, expect, test } from "bun:test";
import { RANDOM_WEAPON_DEFAULTS } from "@hype/contracts/random-weapons";

import { WEAPON_POOL } from "../inventory/random-weapons/pool";
import { rollBase } from "../inventory/random-weapons/roll";
import { findOf, mvmDrops, poolLines, poolShareOf, randomOf } from "./chances";
import { CARD_WEAPONS, cardWeapon } from "./weapons";

/** The number its card has: the one TF2 calls "Upgradeable". */
const ROCKET_LAUNCHER = 205;

/** Every draw of `rollBase` once, with the chance of it. */
function everyRoll(): Map<number, number> {
	const chances = new Map<number, number>();
	const walk = (picks: readonly number[], chance: number): void => {
		let at = 0;
		let open = 0;
		const line = rollBase((from, to) => {
			const pick = picks[at];
			at += 1;
			if (pick === undefined) {
				open ||= to - from;
				return from;
			}
			return from + pick;
		});
		if (open === 0) {
			const card = cardWeapon(line.defindex)?.id ?? line.defindex;
			chances.set(card, (chances.get(card) ?? 0) + chance);
			return;
		}
		for (let pick = 0; pick < open; pick += 1) {
			walk([...picks, pick], chance / open);
		}
	};
	walk([], 1);
	return chances;
}

const sum = (values: readonly { chancePct: number }[]) =>
	values.reduce((total, { chancePct }) => total + chancePct, 0);

describe("the pool", () => {
	test("every weapon of it has a card, and the shares add up to 1", () => {
		const lines = CARD_WEAPONS.map(({ id }) => poolLines(id));
		expect(lines.flat()).toHaveLength(WEAPON_POOL.length);
		const shares = lines.map(poolShareOf);
		expect(shares.reduce((total, share) => total + share, 0)).toBeCloseTo(1, 9);
	});

	test("a share is the chance that the roll gives the weapon", () => {
		for (const [card, chance] of everyRoll()) {
			expect(poolShareOf(poolLines(card))).toBeCloseTo(chance, 9);
		}
	});
});

describe("a find", () => {
	const lines = poolLines(ROCKET_LAUNCHER);

	test("is the chance of a find times the share of the weapon", () => {
		const find = findOf(lines, RANDOM_WEAPON_DEFAULTS);
		expect(find?.chancePct).toBeCloseTo(
			RANDOM_WEAPON_DEFAULTS.finds.chancePct * poolShareOf(lines),
			9
		);
		expect(sum(find?.tiers ?? [])).toBeCloseTo(100, 9);
	});

	test("is none when finds are off or the weapon is not in the pool", () => {
		const off = { ...RANDOM_WEAPON_DEFAULTS, enabled: false };
		expect(findOf(lines, off)).toBeNull();
		expect(findOf([], RANDOM_WEAPON_DEFAULTS)).toBeNull();
	});
});

test("random stats have a range in words, each stat once", () => {
	const random = randomOf(poolLines(ROCKET_LAUNCHER), RANDOM_WEAPON_DEFAULTS);
	const stats = random?.stats ?? [];
	expect(stats.length).toBeGreaterThan(5);
	expect(new Set(stats.map(({ key }) => key)).size).toBe(stats.length);
	expect(stats.filter(({ text }) => text.trim() === "")).toEqual([]);
});

test("the plugin's settings give a chance for every kind of game", () => {
	for (const { chancePct, giantChancePct, tiers } of mvmDrops()) {
		expect(chancePct).toBeGreaterThan(0);
		expect(chancePct).toBeLessThanOrEqual(100);
		expect(giantChancePct).toBeGreaterThanOrEqual(chancePct);
		expect(sum(tiers)).toBeCloseTo(100, 9);
	}
});
