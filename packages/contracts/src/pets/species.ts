// Pet species by their number in pets.cfg (#1608). The data is in
// ./species-rows, which a test keeps equal to that file.
import type { PetFoodKey } from "./care";
import { PET_SPECIES_ROWS } from "./species-rows";

/** Sizes in percent of the `modelscale` in pets.cfg. */
export interface PetSizeLimits {
	max: number;
	min: number;
}

/** The limits of a species without `size_min` and `size_max` in pets.cfg. */
export const PET_SIZE_LIMITS: Readonly<PetSizeLimits> = { max: 125, min: 80 };

export interface PetSpecies {
	/** Whether the model can be tinted. */
	colourable: boolean;
	/** The food it likes best (PET_FOODS, ./care). */
	favourite: PetFoodKey;
	/** Its number in pets.cfg. */
	id: number;
	name: string;
	/** How small and how big one can be (`size_min`, `size_max`). */
	size: Readonly<PetSizeLimits>;
	/** The skin it normally has, a real skin number of the model. */
	skin: number;
	/** The model's own numbers of its skins, where they are not 0 to `skins` - 1. */
	skinNumbers?: readonly number[];
	/** How many skins it has. */
	skins: number;
}

function parseRow(row: string): PetSpecies {
	const [id, name = "", colour, skin, skins = "", favourite, min, max] =
		row.split("|");
	const [count, numbers] = skins.split(":");
	return {
		colourable: colour === "1",
		favourite: favourite as PetFoodKey,
		id: Number(id),
		name,
		size: {
			max: Number(max ?? PET_SIZE_LIMITS.max),
			min: Number(min ?? PET_SIZE_LIMITS.min),
		},
		skin: Number(skin),
		skinNumbers: numbers?.split(" ").map(Number),
		skins: Number(count),
	};
}

/** Every species, by number. */
export const PET_SPECIES: ReadonlyMap<number, PetSpecies> = new Map(
	PET_SPECIES_ROWS.map(parseRow).map((species) => [species.id, species])
);

/** Species that wait for a good picture: no egg gives one until it is there. */
const WITHOUT_PICTURE: ReadonlySet<number> = new Set<number>();

/** The species an egg can give, all with the same chance. */
export const EGG_SPECIES: readonly PetSpecies[] = [
	...PET_SPECIES.values(),
].filter(({ id }) => !WITHOUT_PICTURE.has(id));

/** The species of a pets.cfg number, or null when there is none. */
export const petSpecies = (id: number): PetSpecies | null =>
	PET_SPECIES.get(id) ?? null;

/**
 * The skins of a species as pets.cfg counts them (from 0), its normal one
 * first. An owned pet keeps its place in this list, so it never changes.
 */
export function petBreeds(species: PetSpecies): number[] {
	const others = Array.from({ length: species.skins }, (_, skin) => skin);
	return [species.skin, ...others.filter((skin) => skin !== species.skin)];
}

/** The same list with the model's own skin numbers, which the game is sent. */
export const petSkins = (species: PetSpecies): number[] =>
	petBreeds(species).map((breed) => species.skinNumbers?.[breed] ?? breed);
