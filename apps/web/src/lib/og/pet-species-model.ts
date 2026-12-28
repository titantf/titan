/**
 * What the share card of one species of the Petdex shows (#3608): its picture
 * and number, how many there are and how many players have one.
 */
import {
	type PetDexSpeciesResponse,
	petSpeciesBySlug,
} from "@hype/contracts/pets/dex";
import {
	petDexNumber,
	petPicture,
	petSlug,
} from "@hype/contracts/pets/picture";
import type { PetSpecies } from "@hype/contracts/pets/species";

import type { DetailCardModel } from "./detail-card";
import { cardRead } from "./read";
import { countOf, formatCount } from "./text";
import { CARD_CACHE } from "./theme";

/** `numbers` is null when the API did not answer: they are left out then. */
export function petSpeciesCard(
	species: PetSpecies,
	numbers: PetDexSpeciesResponse | null
): DetailCardModel {
	const number = petDexNumber(species.id);
	const counted = numbers?.computedAt ? numbers : null;
	const start = `${species.name}, pet ${number} in the titan.tf Petdex`;
	return {
		alt: counted ? `${start}: ${countOf(counted.exist, "pet")}` : start,
		art: { kind: "item", src: petPicture(species) },
		facts: [
			{ label: "Number", value: number },
			...(counted
				? [
						{ label: "In existence", value: formatCount(counted.exist) },
						{ label: "Owners", value: formatCount(counted.owners) },
					]
				: []),
		],
		kind: "Petdex",
		title: species.name,
	};
}

/** `/pets/<name>`. */
export async function loadPetSpecies(
	slug: string | undefined
): Promise<DetailCardModel | null> {
	const species = petSpeciesBySlug(slug ?? "");
	return species
		? petSpeciesCard(
				species,
				await cardRead<PetDexSpeciesResponse>(
					`/api/pets/dex/${petSlug(species.name)}`,
					CARD_CACHE.catalogue
				)
			)
		: null;
}
