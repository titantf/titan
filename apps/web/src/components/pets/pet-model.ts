// The 3D model of a pet (#2037, #2053), for the item viewer. Every species has
// its own file, made by tools/tf-assets/pet_models.py: the pet as it stands in
// the game, with all its skins and at its `modelscale`.
// The popover is on every page, so there is nothing in 3D here.
import type { PetCopyView } from "@hype/contracts/pets/copy-view";
import { petEffectName } from "@hype/contracts/pets/words";
import type { UnusualEffectView } from "@hype/contracts/unusual-effects";

/**
 * How many species have a file: their numbers in pets.cfg go up from 1, and a
 * new one comes last. Put its file on the site first, then count it here.
 */
export const PETS_WITH_A_MODEL = 171;

/** The file of a pet's model in the asset folder; null for a species without. */
export function petModelOf(
	pet: Pick<PetCopyView, "species"> | null | undefined
): string | null {
	return pet && pet.species > 0 && pet.species <= PETS_WITH_A_MODEL
		? `pets/${pet.species}.glb`
		: null;
}

/** The effects a common pet can have (PET_EFFECTS), by TF2's effect id. */
export const PET_EFFECT_IDS: Readonly<Record<string, number>> = {
	unusual_aurora_parent: 369,
	unusual_autumnbreeze_parent: 418,
	unusual_butterfly_parent_purple: 415,
	unusual_calmsnowfall_parent: 396,
	unusual_icrown_parent_purple: 367,
	unusual_pigeons_white_parent: 359,
	unusual_sizzling_parent: 364,
	unusual_spaceorbit_parent: 412,
};

/** The effect the game shows on a pet: its Unusual one, else its small one. */
export function petEffectView(
	pet: Pick<PetCopyView, "effect"> | null | undefined,
	unusual: UnusualEffectView | null | undefined
): UnusualEffectView | null {
	const id = pet && PET_EFFECT_IDS[pet.effect];
	return (
		unusual ?? (pet && id ? { id, name: petEffectName(pet.effect) } : null)
	);
}
