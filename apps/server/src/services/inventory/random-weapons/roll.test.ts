// The one roller of the weapons with random stats (#1838): the number of stats
// of each tier, every value inside its range, one stat per group and none the
// TF2 weapon has already, a name from the stats, a robot of its class for a
// Mythic and an Exotic (#2929), and chances that add up.
import { describe, expect, test } from "bun:test";
import {
	RANDOM_WEAPON_DEFAULTS,
	RANDOM_WEAPON_TIERS,
	type RandomWeaponSettings,
	type RandomWeaponTier,
} from "@hype/contracts/random-weapons";
import { tf2Stat, tf2StatRange } from "@hype/contracts/stats/item-stats";
import { KeptWeapon } from "@hype/game-contract";

import { WEAPON_POOL } from "./pool";
import { robotsFor } from "./robots";
import { chance, rangeOf, rollBase, rollRandomWeapon, rollTier } from "./roll";
import { mergeRandomWeaponSettings } from "./settings";
import { ROLL_STATS, STAT_GROUPS, statsFor } from "./stats";

const ONLY: Record<RandomWeaponTier, RandomWeaponSettings["finds"]["tiers"]> = {
	base: { base: 1, exotic: 0, mythic: 0 },
	exotic: { base: 0, exotic: 1, mythic: 0 },
	mythic: { base: 0, exotic: 0, mythic: 1 },
};

/** The same numbers on every run, so a chance test can never fail by luck. */
function seeded(seed: number) {
	let state = seed;
	return (min: number, max: number) => {
		state = (state * 48_271) % 2_147_483_647;
		return min + Math.floor((state / 2_147_483_647) * (max - min));
	};
}

const groupOf = (id: number) =>
	Object.keys(STAT_GROUPS).find((group) => STAT_GROUPS[group]?.includes(id));

describe("every weapon in every tier", () => {
	for (const tier of RANDOM_WEAPON_TIERS) {
		test(`${tier}: the stats, their ranges, the name and the robot are right`, () => {
			const draw = seeded(1838);
			const { max, min } = RANDOM_WEAPON_DEFAULTS.goodStats[tier];
			for (const weapon of WEAPON_POOL) {
				const rolled = rollRandomWeapon({
					draw,
					settings: RANDOM_WEAPON_DEFAULTS,
					source: "find",
					tiers: ONLY[tier],
					weapon,
				});
				const rolls = rolled.rolls ?? [];
				const good = rolls.filter((roll) => roll.good);
				expect(rolled.tier).toBe(tier);
				expect(good.length).toBeGreaterThanOrEqual(min);
				expect(good.length).toBeLessThanOrEqual(max);
				expect(rolls.length - good.length).toBeLessThanOrEqual(1);
				expect(rolls.filter((roll) => roll.special)).toHaveLength(
					tier === "exotic" ? 1 : 0
				);

				const groups = rolls.map(({ id }) => groupOf(id));
				expect(new Set(groups).size).toBe(rolls.length);
				for (const id of weapon.own) {
					expect(groups).not.toContain(groupOf(id) ?? "none");
				}
				for (const roll of rolls) {
					const value = rolled.attrs.find(({ id }) => id === roll.id)?.value;
					const low = Math.min(roll.best, roll.worst);
					const high = Math.max(roll.best, roll.worst);
					expect(value).toBeGreaterThanOrEqual(low);
					expect(value).toBeLessThanOrEqual(high);
					expect(tf2Stat(roll.id, value ?? 0)?.tone).toBe(
						roll.good ? "good" : "bad"
					);
				}

				expect(rolled.title).toContain(weapon.name);
				expect(rolled.title).not.toBe(weapon.name);
				if (tier === "base") {
					expect(rolled.robot).toBeUndefined();
				} else {
					expect(robotsFor(weapon, tier)).toContainEqual(rolled.robot as never);
				}
				// What the database and the game accept.
				expect(KeptWeapon.safeParse(rolled).success).toBe(true);
			}
		});
	}
});

describe("the approved list", () => {
	test("every stat has TF2's words, a range and its own key", () => {
		expect(new Set(ROLL_STATS.map(({ key }) => key)).size).toBe(
			ROLL_STATS.length
		);
		for (const stat of ROLL_STATS) {
			expect(STAT_GROUPS[stat.group]).toContain(stat.id);
			for (const kind of stat.kinds) {
				const { best, worst } = rangeOf(stat, { kind }, {});
				expect(tf2StatRange(stat.id, worst, best)?.tone).toBe(
					stat.good ? "good" : "bad"
				);
			}
		}
	});

	test("every weapon can be a full Exotic with a bad stat", () => {
		for (const weapon of WEAPON_POOL) {
			const can = statsFor(weapon);
			expect(can.some((stat) => stat.special)).toBe(true);
			expect(can.some((stat) => !stat.good)).toBe(true);
		}
	});
});

describe("chances", () => {
	const share = (times: number, hit: () => boolean) => {
		let hits = 0;
		for (let i = 0; i < times; i += 1) {
			hits += hit() ? 1 : 0;
		}
		return (hits / times) * 100;
	};

	test("a chance of 0 never hits and one of 100 always does", () => {
		const draw = seeded(7);
		expect(share(1000, () => chance(0, draw))).toBe(0);
		expect(share(1000, () => chance(100, draw))).toBe(100);
		expect(share(100_000, () => chance(8, draw))).toBeCloseTo(8, 0);
	});

	test("tiers come as often as their shares say", () => {
		const draw = seeded(11);
		const { tiers } = RANDOM_WEAPON_DEFAULTS.finds;
		for (const tier of RANDOM_WEAPON_TIERS) {
			const part = share(100_000, () => rollTier(tiers, draw) === tier);
			expect(Math.abs(part - tiers[tier])).toBeLessThan(0.5);
		}
	});

	test("every class is as likely as the others", () => {
		const draw = seeded(13);
		for (let classType = 1; classType <= 9; classType += 1) {
			const part = share(20_000, () => rollBase(draw).classType === classType);
			expect(Math.abs(part - 100 / 9)).toBeLessThan(1);
		}
	});
});

describe("settings", () => {
	test("a saved row changes only what it holds", () => {
		const settings = mergeRandomWeaponSettings({
			finds: { chancePct: 20 },
			ranges: { damage: { best: 1.3, worst: 1.1 } },
		});
		expect(settings.finds).toEqual({
			...RANDOM_WEAPON_DEFAULTS.finds,
			chancePct: 20,
		});
		expect(settings.chests).toEqual(RANDOM_WEAPON_DEFAULTS.chests);
		expect(settings.ranges).toEqual({ damage: { best: 1.3, worst: 1.1 } });
	});

	test("a row that makes no sense reads as the defaults", () => {
		for (const saved of [null, 5, { finds: { chancePct: 400 } }]) {
			expect(mergeRandomWeaponSettings(saved)).toEqual(RANDOM_WEAPON_DEFAULTS);
		}
	});
});
