// Server-side reads of the Petdex (#3608). Every species is on it, whether
// somebody has one or not: the list comes from the contracts, so a species
// added there is on the page by itself, and the API only adds the counts.
import {
	type PetDexNumbers,
	type PetDexResponse,
	type PetDexSpeciesResponse,
	petAddedOn,
	petIsNew,
} from "@hype/contracts/pets/dex";
import { PET_EGG_POOLS } from "@hype/contracts/pets/egg-pools";
import { PET_EGG_KEYS } from "@hype/contracts/pets/eggs";
import { petSlug } from "@hype/contracts/pets/picture";
import { EGG_SPECIES, type PetSpecies } from "@hype/contracts/pets/species";
import { cache } from "react";

import { apiGetPublic } from "@/lib/api";

import type { DexCard } from "./dex-list";

/** The API counts once an hour and serves the counts with a 60 s cache. */
const REVALIDATE = { revalidate: 60 };

/** The eggs players find that can give the species, the plainest first. */
export const eggsOf = ({ id }: Pick<PetSpecies, "id">) =>
	PET_EGG_KEYS.filter((key) =>
		PET_EGG_POOLS[key].species.some((species) => species.id === id)
	);

/** Every card; `counted` is null while the counts are not known. */
export function dexCards(counted: readonly PetDexNumbers[] | null): DexCard[] {
	const numbers = new Map(counted?.map((entry) => [entry.id, entry]));
	return EGG_SPECIES.map((species) => {
		const { id, name } = species;
		return {
			added: petAddedOn(id),
			eggs: eggsOf(species),
			exist: counted && (numbers.get(id)?.exist ?? 0),
			id,
			isNew: petIsNew(id),
			name,
			rarities: numbers.get(id)?.rarities.map(({ rarity }) => rarity) ?? [],
		};
	});
}

/** The cards with their counts; without them when the API does not answer. */
export async function loadDexCards(): Promise<DexCard[]> {
	const answer = await apiGetPublic<PetDexResponse>(
		"/api/pets/dex",
		{},
		REVALIDATE
	).catch(() => null);
	return dexCards(answer?.computedAt ? answer.species : null);
}

/** What the API knows of one species; null when it does not answer. */
export const loadDexSpecies = cache(
	(species: PetSpecies): Promise<PetDexSpeciesResponse | null> =>
		apiGetPublic<PetDexSpeciesResponse>(
			`/api/pets/dex/${petSlug(species.name)}`,
			{},
			REVALIDATE
		).catch(() => null)
);
