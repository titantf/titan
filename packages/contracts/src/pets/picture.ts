// The picture of a pet species (#1608), and its page and number in the Petdex
// (#3608). Picture and page are named after the species. The pictures are one
// file for each species in the website's public/art/pets/items;
// pet-picture.test.ts in apps/web keeps the files and the species list in step.
//
// Pure, no zod, and without the list of species: a page that only links to a
// species does not load all of them.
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

/** The Petdex on the website; its pages are below it. */
export const PETDEX_PATH = "/pets";

/** "#007": the number of a species, which never changes. */
export const petDexNumber = (id: number): string =>
	`#${String(id).padStart(3, "0")}`;

/** The page of one species. */
export const petPagePath = ({ name }: Pick<PetSpecies, "name">): string =>
	`${PETDEX_PATH}/${petSlug(name)}`;
