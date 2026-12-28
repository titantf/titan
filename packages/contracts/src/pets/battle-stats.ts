// Attack, Defence and Health of a pet (#3611). Only pets fight pets: none of
// this ever changes the damage, health or speed of a player (#1608).
//
// Pure data and functions, no zod: web and native import this file.
import type { PetCopy } from "../pets";
import { type PetBattleStats, petBattleBase } from "./battle-bases";
import {
	PET_BATTLE_ROLL_MAX,
	PET_RARITIES,
	type PetGenes,
	type PetMood,
	petMood,
	petRarity,
} from "./genes";
import { petLevel } from "./perks";

/** The genes with a roll of 1 to PET_BATTLE_ROLL_MAX, in this order for good. */
export const PET_BATTLE_GENES = ["attack", "defence", "health"] as const;

/** Percent more of all three with each level after the first. */
export const PET_BATTLE_LEVEL_PCT = 5;

/** Percent more of all three with each step of rarity above Common. */
export const PET_BATTLE_RARITY_PCT = 2;

/** Percent more by personality: one stat by ten or two by five. */
export const PET_BATTLE_MOODS: Readonly<
	Record<PetMood, Readonly<Partial<PetBattleStats>>>
> = {
	brave: { attack: 10 },
	calm: { defence: 10 },
	curious: { attack: 5, defence: 5 },
	lazy: { health: 10 },
	playful: { attack: 5, health: 5 },
	shy: { defence: 5, health: 5 },
};

/** A roll that follows from the moment a pet hatched, so it never changes. */
const rollFrom = (born: number, at: number): number =>
	((((born % 1_000_003) * (at * 7919 + 104_729)) % 99_991) %
		PET_BATTLE_ROLL_MAX) +
	1;

/**
 * The genes with a roll for each stat. A pet from before battles has none
 * stored: it has the one that follows from the moment it hatched.
 */
export function withBattleGenes({
	born,
	genes,
}: Pick<PetCopy, "born" | "genes">): PetGenes {
	const hatched = new Date(born).getTime();
	const filled: PetGenes = { ...genes };
	for (const [at, key] of PET_BATTLE_GENES.entries()) {
		const roll = rollFrom(hatched, at);
		const { hidden = [0, 0], shown = 0 } = genes[key] ?? {};
		filled[key] = {
			hidden: [hidden[0] || roll, hidden[1] || roll],
			shown: shown || roll,
		};
	}
	return filled;
}

/** What a pet fights with, at the level it has now. */
export function petBattleStats(
	pet: Pick<PetCopy, "born" | "genes" | "species"> & { xp?: number | null }
): PetBattleStats {
	const base = petBattleBase(pet.species);
	const genes = withBattleGenes(pet);
	const mood = PET_BATTLE_MOODS[petMood(genes)];
	const level = 100 + (petLevel(pet.xp ?? 0) - 1) * PET_BATTLE_LEVEL_PCT;
	const rarity =
		100 + PET_RARITIES.indexOf(petRarity(genes)) * PET_BATTLE_RARITY_PCT;
	const stat = (key: keyof PetBattleStats): number =>
		Math.round(
			((base[key] + (genes[key]?.shown ?? 0)) *
				level *
				rarity *
				(100 + (mood[key] ?? 0))) /
				1_000_000
		);
	return {
		attack: stat("attack"),
		defence: stat("defence"),
		health: stat("health"),
	};
}
