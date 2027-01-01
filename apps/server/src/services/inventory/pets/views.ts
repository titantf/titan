// What the website and the game read of a pet copy (#1608). Both levels of
// detail are made here, and neither holds a hidden gene: a buyer or a visitor
// must never learn more than the owner's own page shows.
import type { PetCopy } from "@hype/contracts/pets";
import type {
	OwnPet,
	PetPerkView,
	PetTitleView,
	PetView,
} from "@hype/contracts/pets/api";
import { petBattleStats } from "@hype/contracts/pets/battle-stats";
import { petHunger, shownPetFood } from "@hype/contracts/pets/care";
import { earnedPetTitles } from "@hype/contracts/pets/earned-titles";
import { petGender } from "@hype/contracts/pets/gender";
import {
	PET_PERKS,
	petColour,
	petEffect,
	petMood,
	petRarity,
	petSize,
	petSkin,
} from "@hype/contracts/pets/genes";
import {
	type PetPerks,
	petLevel,
	petNextLevelXp,
	petPerks,
} from "@hype/contracts/pets/perks";
import { petSpecies } from "@hype/contracts/pets/species";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import type { mongoose } from "@hype/db";

import { type StoreItemLike, toItemDefView } from "../catalog";
import { shinyMark } from "../shiny";

/** A pet's row as these views read it. */
export interface PetRow {
	_id: mongoose.Types.ObjectId;
	favourite?: boolean | null;
	itemId: mongoose.Types.ObjectId;
	pet: PetCopy;
	serial?: number | null;
	shiny?: boolean | null;
	/** Effect id of an Unusual pet (#1949). */
	unusual?: number | null;
}

/** The fields of `PetRow`, as a projection. */
export const PET_ROW_FIELDS = {
	favourite: 1,
	itemId: 1,
	pet: 1,
	serial: 1,
	shiny: 1,
	unusual: 1,
} as const;

const perkViews = (perks: PetPerks): PetPerkView[] =>
	PET_PERKS.flatMap((key) => {
		const tenths = perks[key] ?? 0;
		return tenths > 0 ? [{ key, tenths }] : [];
	});

/**
 * What everyone may see of a pet; null for a species that is no more. `title`
 * is the one it wears (./title-views.ts).
 */
export function petView(
	row: PetRow,
	item: StoreItemLike,
	title: PetTitleView | null
): PetView | null {
	const { pet } = row;
	const species = petSpecies(pet.species);
	if (!species) {
		return null;
	}
	const level = petLevel(pet.xp);
	const unusual = unusualView(row.unusual);
	return {
		born: new Date(pet.born).toISOString(),
		colour: petColour(pet.genes, species),
		effect: unusual ? "" : petEffect(pet.genes),
		favouriteFood: species.favourite,
		gender: petGender(pet),
		generation: pet.generation,
		grownAt: pet.grownAt ? new Date(pet.grownAt).toISOString() : null,
		id: String(row._id),
		item: toItemDefView(item),
		level,
		litters: pet.litters ?? 0,
		mood: petMood(pet.genes),
		name: pet.name,
		nextLevelXp: petNextLevelXp(pet.xp),
		parents: [...pet.parents],
		perks: perkViews(petPerks(pet.genes, level, "fed")),
		rarity: petRarity(pet.genes),
		restsUntil: pet.restsUntil ? new Date(pet.restsUntil).toISOString() : null,
		serial: row.serial ?? null,
		size: petSize(pet.genes, species),
		skin: petSkin(pet.genes, species),
		species: species.id,
		speciesName: species.name,
		stats: petBattleStats(pet),
		title,
		unusual,
		xp: pet.xp,
		...shinyMark(row.shiny),
	};
}

/** The same with what only its owner sees: how hungry it is and what it does now. */
export function ownPetView(
	row: PetRow,
	item: StoreItemLike,
	title: PetTitleView | null,
	{ equipped, inLoadout }: Pick<OwnPet, "equipped" | "inLoadout">
): OwnPet | null {
	const view = petView(row, item, title);
	if (!view) {
		return null;
	}
	const { food, genes } = row.pet;
	const hunger = petHunger(food);
	return {
		...view,
		earnedTitles: earnedPetTitles(row.pet),
		equipped,
		favourite: Boolean(row.favourite),
		food: shownPetFood(food),
		hunger,
		inLoadout,
		perksNow: perkViews(petPerks(genes, view.level, hunger)),
	};
}
