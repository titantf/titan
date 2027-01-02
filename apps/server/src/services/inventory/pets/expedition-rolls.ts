// What a pet expedition (#3612) brings back, worked out once when the pets
// leave. The numbers are in @hype/contracts/pets/expeditions.
import { petBattleStats } from "@hype/contracts/pets/battle-stats";
import { PET_EGG_KEYS } from "@hype/contracts/pets/eggs";
import { expeditionLog } from "@hype/contracts/pets/expedition-log";
import {
	EXPEDITION_FAILED,
	EXPEDITION_SUCCESS,
	type ExpeditionPlace,
	expeditionEggWeights,
	expeditionPay,
	findOneIn,
} from "@hype/contracts/pets/expeditions";
import { type RandomSource, rollPetGenes } from "@hype/contracts/pets/genes";
import { COMMON_SPECIES, petSpecies } from "@hype/contracts/pets/species";
import { pick, pickWeighted } from "@hype/db/lib/fair";

import type { NumberedPet } from "./bred-pets";

export interface TripRewards {
	credits: number;
	/** A key of PET_EGG_KEYS. */
	egg?: string | null;
	/** Keys of PET_FOODS, one for each piece. */
	foods: string[];
	/** For each pet. */
	xp: number;
}

export interface TripRoll {
	log: string[];
	rewards: TripRewards;
	success: boolean;
}

/** How many of `tries` were a hit, each one in `oneIn`. */
function hits(random: RandomSource, tries: number, oneIn: number): number {
	let count = 0;
	for (let at = 0; at < tries; at += 1) {
		count += random() * oneIn < 1 ? 1 : 0;
	}
	return count;
}

export function rollTrip(
	random: RandomSource,
	{
		canFindEgg,
		chancePct,
		hours,
		now,
		pets,
		place,
	}: {
		canFindEgg: boolean;
		chancePct: number;
		hours: number;
		now: Date;
		pets: readonly NumberedPet[];
		place: ExpeditionPlace;
	}
): TripRoll {
	const success = random() * 100 < chancePct;
	const rule = success ? EXPEDITION_SUCCESS : EXPEDITION_FAILED;
	const petHours = hours * pets.length;
	const foods = hits(random, petHours, findOneIn(rule.foodOneIn, place));
	const foundEgg =
		canFindEgg &&
		rule.eggOneIn !== null &&
		hits(random, petHours, findOneIn(rule.eggOneIn, place)) > 0;
	const weights = expeditionEggWeights(place.level);
	const wild = pick(COMMON_SPECIES);
	return {
		log: expeditionLog(
			{
				hours,
				pets: pets.map(({ pet }) => ({
					...petBattleStats(pet),
					name: pet.name || (petSpecies(pet.species)?.name ?? "Your pet"),
				})),
				place: place.name,
				success,
				wild: {
					...petBattleStats({
						born: now,
						genes: rollPetGenes(random, wild),
						species: wild.id,
						xp: pets[0]?.pet.xp,
					}),
					species: wild.id,
				},
			},
			random
		),
		rewards: {
			...expeditionPay(place.level, { hours, pets: pets.length, success }),
			egg: foundEgg
				? pickWeighted(PET_EGG_KEYS, (egg) => weights[egg], random())
				: null,
			foods: Array.from({ length: foods }, () => place.food),
		},
		success,
	};
}
