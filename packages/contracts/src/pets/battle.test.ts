/** Battle stats and battles (#3611): the rolls, what raises them, and that no species wins everything. */
import { describe, expect, test } from "bun:test";

import type { PetCopy } from "../pets";
import { type PetBattle, petBattle, petPower } from "./battle";
import {
	PET_BASE_TOTAL,
	PET_BATTLE_ROWS,
	type PetBattleStats,
	petBattleBase,
} from "./battle-bases";
import {
	PET_BATTLE_GENES,
	PET_BATTLE_MOODS,
	petBattleStats,
	withBattleGenes,
} from "./battle-stats";
import { rollYoungGenes } from "./breeding";
import {
	PET_BATTLE_ROLL_MAX,
	PET_MOODS,
	PET_RARITIES,
	type PetGene,
	type PetGenes,
	type RandomSource,
	rollPetGenes,
} from "./genes";
import { PET_LEVEL_XP } from "./perks";
import { PET_SPECIES, type PetSpecies } from "./species";

/** The same numbers on every run (a small linear generator). */
function seeded(seed: number): RandomSource {
	let state = seed;
	return () => {
		state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
		return state / 4_294_967_296;
	};
}

const gene = (shown: number): PetGene => ({ hidden: [shown, shown], shown });

/** The genes of a pet with the same roll for all three. */
const genesOf = (roll: number, more: PetGenes = {}): PetGenes => ({
	attack: gene(roll),
	defence: gene(roll),
	health: gene(roll),
	...more,
});

const BORN = new Date("2026-12-24T12:00:00.123Z");

const statsOf = (more: Partial<PetCopy> = {}): PetBattleStats =>
	petBattleStats({ born: BORN, genes: genesOf(8), species: 1, xp: 0, ...more });

const xpOf = (level: number): number => PET_LEVEL_XP[level - 1] ?? 0;

const seal = PET_SPECIES.get(1) as PetSpecies;

describe("the numbers of a species", () => {
	test("there is one row for each, with the same name", () => {
		const known = PET_BATTLE_ROWS.map((row) => row.split("|").slice(0, 2));
		expect(known).toEqual(
			[...PET_SPECIES.values()].map(({ id, name }) => [String(id), name])
		);
	});

	test("all share out the same total, inside the same limits", () => {
		for (const id of PET_SPECIES.keys()) {
			const base = petBattleBase(id);
			expect(petPower(base)).toBe(PET_BASE_TOTAL);
			expect(Math.min(...Object.values(base))).toBeGreaterThanOrEqual(35);
			expect(Math.max(...Object.values(base))).toBeLessThanOrEqual(75);
		}
	});
});

describe("the rolls of a copy", () => {
	test("an egg gives 1 to 15 for each, and every number comes out", () => {
		const random = seeded(3611);
		const seen = new Set<number>();
		for (let at = 0; at < 1000; at += 1) {
			const genes = rollPetGenes(random, seal);
			for (const key of PET_BATTLE_GENES) {
				seen.add(genes[key].shown);
			}
		}
		expect([...seen].sort((a, b) => a - b)).toEqual(
			Array.from({ length: PET_BATTLE_ROLL_MAX }, (_, at) => at + 1)
		);
	});

	test("a pet from before has rolls that never change", () => {
		const old = { born: BORN, genes: {} };
		const filled = withBattleGenes(old);
		expect(withBattleGenes(old)).toEqual(filled);
		for (const key of PET_BATTLE_GENES) {
			expect(filled[key]?.shown).toBeGreaterThanOrEqual(1);
			expect(filled[key]?.shown).toBeLessThanOrEqual(PET_BATTLE_ROLL_MAX);
		}
		const seen = Array.from({ length: 300 }, (_, at) => {
			const born = new Date(BORN.getTime() + at * 61_007);
			return withBattleGenes({ born, genes: {} }).attack?.shown;
		});
		expect(new Set(seen).size).toBe(PET_BATTLE_ROLL_MAX);
	});

	test("stored rolls and every other gene stay as they are", () => {
		const genes = genesOf(3, { mood: gene(2) });
		expect(withBattleGenes({ born: BORN, genes })).toEqual(genes);
	});

	test("the young get theirs from their parents, but for the few new ones", () => {
		const random = seeded(2017);
		const parent = (roll: number) => ({ genes: genesOf(roll), species: seal });
		const pair = [parent(15), parent(14)] as const;
		const rolls = Array.from(
			{ length: 1000 },
			() => rollYoungGenes(random, [...pair], seal).attack.shown
		);
		const handedOn = rolls.filter((roll) => roll >= 14).length;
		expect(handedOn).toBeGreaterThan(950);
		expect(rolls).toContain(14);
		expect(rolls).toContain(15);
	});
});

describe("what raises the stats", () => {
	test("each level raises all three", () => {
		for (let level = 2; level <= PET_LEVEL_XP.length; level += 1) {
			const now = statsOf({ xp: xpOf(level) });
			const before = statsOf({ xp: xpOf(level - 1) });
			for (const key of PET_BATTLE_GENES) {
				expect(now[key]).toBeGreaterThan(before[key]);
			}
		}
	});

	test("rarity helps less than two levels and a half", () => {
		const mythic = statsOf({ genes: genesOf(8, { strength: gene(5) }) });
		expect(petPower(mythic)).toBeGreaterThan(petPower(statsOf()));
		expect(petPower(mythic)).toBeLessThan(petPower(statsOf({ xp: xpOf(4) })));
	});

	test("every personality gives the same ten percent, at other places", () => {
		for (const mood of PET_MOODS) {
			const given = Object.values(PET_BATTLE_MOODS[mood]);
			expect(given.reduce((sum, pct) => sum + pct, 0)).toBe(10);
		}
		const brave = statsOf({
			genes: genesOf(8, { mood: gene(PET_MOODS.indexOf("brave")) }),
		});
		const calm = statsOf();
		expect(brave.attack).toBeGreaterThan(calm.attack);
		expect(brave.defence).toBeLessThan(calm.defence);
	});
});

/** How often the first one wins, out of `count`. */
function wins(
	pair: readonly [PetBattleStats, PetBattleStats],
	random: RandomSource,
	count: number
): number {
	let won = 0;
	for (let at = 0; at < count; at += 1) {
		won += petBattle(pair, random).winner === 0 ? 1 : 0;
	}
	return won / count;
}

describe("a battle", () => {
	test("the same source gives the same battle", () => {
		const pair = [statsOf(), statsOf({ species: 30 })] as const;
		const one = petBattle(pair, seeded(7));
		expect(petBattle(pair, seeded(7))).toEqual(one);
		expect(one.hits.length).toBeGreaterThan(1);
	});

	test("they hit in turns until one has no Health left", () => {
		const random = seeded(8);
		for (let at = 0; at < 200; at += 1) {
			const { hits, winner }: PetBattle = petBattle(
				[statsOf({ species: 78 }), statsOf({ species: 88 })],
				random
			);
			for (const [turn, { by, damage, left }] of hits.entries()) {
				expect(by).not.toBe(hits[turn - 1]?.by as never);
				expect(damage).toBeGreaterThan(0);
				expect(left === 0).toBe(turn === hits.length - 1);
			}
			expect(hits.at(-1)?.by).toBe(winner);
		}
	});

	test("it always ends, also when neither can hurt the other", () => {
		const wall = { attack: 1, defence: 500, health: 500 };
		const { hits } = petBattle([wall, wall], seeded(9));
		expect(hits).toHaveLength(60);
	});

	test("no species wins everything, and none loses everything", () => {
		const random = seeded(3612);
		const stats = [...PET_SPECIES.keys()].map((species) =>
			statsOf({ species })
		);
		const won = stats.map(() => 0);
		for (const [a, first] of stats.entries()) {
			for (const [b, second] of stats.entries()) {
				if (a !== b) {
					const winner = petBattle([first, second], random).winner ? b : a;
					won[winner] = (won[winner] ?? 0) + 1;
				}
			}
		}
		const fights = 2 * (stats.length - 1);
		const shares = won.map((count) => count / fights);
		expect(Math.min(...shares)).toBeGreaterThan(0.25);
		expect(Math.max(...shares)).toBeLessThan(0.75);
	});

	test("care beats luck: a grown Common beats a young Mythic", () => {
		const common = statsOf({ xp: xpOf(10) });
		const mythic = statsOf({
			genes: genesOf(8, { strength: gene(PET_RARITIES.indexOf("Mythic")) }),
		});
		expect(wins([common, mythic], seeded(1), 1000)).toBeGreaterThan(0.9);
	});

	test("one level more helps, but does not settle it", () => {
		const share = wins(
			[statsOf({ xp: xpOf(6) }), statsOf({ xp: xpOf(5) })],
			seeded(2),
			4000
		);
		expect(share).toBeGreaterThan(0.51);
		expect(share).toBeLessThan(0.7);
	});
});
