// A pet nobody bred (#1608): just out of its egg, or a stray (#3610).
import type { PetCopy } from "@hype/contracts/pets";
import { PET_FOOD_MAX } from "@hype/contracts/pets/care";
import { rollPetGender } from "@hype/contracts/pets/gender";
import { type PetRarityOdds, rollPetGenes } from "@hype/contracts/pets/genes";
import type { PetSpecies } from "@hype/contracts/pets/species";
import { withoutSmallEffect } from "@hype/contracts/pets/unusual-list";
import { randomFloat } from "@hype/db/lib/fair";

/** An adult, full, level 1 and without a name; `hatchEgg` makes it a baby. */
export function newPet(
	species: PetSpecies,
	odds: PetRarityOdds,
	unusual: boolean
): PetCopy {
	const genes = rollPetGenes(randomFloat, species, odds);
	return {
		born: new Date(),
		food: PET_FOOD_MAX,
		gender: rollPetGender(randomFloat),
		generation: 1,
		genes: unusual ? withoutSmallEffect(genes) : genes,
		name: "",
		parents: [],
		species: species.id,
		xp: 0,
	};
}
