// The picture of a pet species (#1608), and its page and number in the Petdex
// (#3608). Picture and page are named after the species. The pictures are one
// file for each species in the website's public/art/pets/items, in its normal
// skin, and one for each other skin it has in public/art/pets/skins (#6996);
// pet-picture.test.ts in apps/web keeps the files and the species list in step.
//
// Pure, no zod, and without the list of species: a page that only links to a
// species does not load all of them.
import type { PetCopyView } from "./copy-view";
import type { PetSpecies } from "./species";

const APOSTROPHES = /'/g;
const NOT_WORDS = /[^a-z0-9]+/g;
const OUTER_DASHES = /^-|-$/g;

/**
 * "Cosmetic Case (Official)" is "cosmetic-case-official": the name of the
 * picture file, and of the species' page in the Petdex (./dex).
 */
export const petSlug = (name: string): string =>
	name
		.toLowerCase()
		.replace(APOSTROPHES, "")
		.replace(NOT_WORDS, "-")
		.replace(OUTER_DASHES, "");

/** The `image` of a pet's item: a path on the website, as the catalogue has it. */
export const petPicture = ({ name }: Pick<PetSpecies, "name">): string =>
	`art/pets/items/${petSlug(name)}.webp`;

/**
 * The skin a species normally has where that is not 0, by its number: a copy of
 * those in ./species-rows (the test compares them).
 */
export const PET_NORMAL_SKINS: Readonly<Record<number, number>> = {
	9: 7,
	10: 6,
	11: 11,
	12: 15,
	13: 3,
	72: 2,
};

/**
 * The picture of one pet, in the skin it has (#6996): that of its species, or
 * the one of its other skin. Its colour, size and effect are drawn over it.
 */
export const petCopyPicture = ({
	skin,
	species,
	speciesName,
}: Pick<PetCopyView, "skin" | "species" | "speciesName">): string =>
	skin === (PET_NORMAL_SKINS[species] ?? 0)
		? petPicture({ name: speciesName })
		: `art/pets/skins/${petSlug(speciesName)}-${skin}.webp`;

/** The Petdex on the website; its pages are below it. */
export const PETDEX_PATH = "/pets";

/** "#007": the number of a species, which never changes. */
export const petDexNumber = (id: number): string =>
	`#${String(id).padStart(3, "0")}`;

/** The page of one species. */
export const petPagePath = ({ name }: Pick<PetSpecies, "name">): string =>
	`${PETDEX_PATH}/${petSlug(name)}`;
