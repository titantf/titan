// What every place that shows a pet copy says of it (#1608): the tile, the
// hover card, a trade, a listing, a stake. It is one of the fields of
// ItemCopyView (../item-copy). Hidden genes are not in it, for its owner
// neither: nothing on the site could prove them to a buyer, so a claim about
// them would only be good for a scam.
//
// Pure data and functions, no zod: web and native import this file.
import type { PetCopy } from "../pets";
import type { PetBattleStats } from "./battle-bases";
import { petBattleStats } from "./battle-stats";
import { type PetHunger, petHunger } from "./care";
import { wornEarnedTitle } from "./earned-titles";
import { type PetGender, petGender } from "./gender";
import {
	type PetMood,
	type PetPerk,
	type PetRarity,
	petColour,
	petEffect,
	petMood,
	petRarity,
	petSize,
	petSkin,
} from "./genes";
import { petLevel, petPerks } from "./perks";
import { petSpecies } from "./species";

/** A perk in tenths of a percent: 45 is 4.5 %. */
export interface PetPerkAmount {
	key: PetPerk;
	tenths: number;
}

export interface PetCopyView {
	/** ISO time it hatched. */
	born: string;
	/** Tint "RRGGBB"; "" for none. */
	colour: string;
	/** Particle system on it; "" for none, and for an Unusual pet. */
	effect: string;
	gender: PetGender;
	/** 1 for a pet nobody bred. */
	generation: number;
	/** ISO time it is no longer a baby (./age); null for one that never was. */
	grownAt: string | null;
	hunger: PetHunger;
	level: number;
	/** Litters it had (./rest). */
	litters: number;
	mood: PetMood;
	/** The name its owner gave it; "" for none. */
	name: string;
	/** Item serials of its parents; empty for a pet nobody bred. */
	parents: number[];
	/** Its perks at this level when it is fed. */
	perks: PetPerkAmount[];
	rarity: PetRarity;
	/** ISO time it can breed again; null for one that need not rest. */
	restsUntil: string | null;
	/** Percent of the species' normal size. */
	size: number;
	/** Skin number of the model. */
	skin: number;
	/** Its number in pets.cfg. */
	species: number;
	speciesName: string;
	/** What it fights other pets with (./battle-stats). */
	stats: PetBattleStats;
	/**
	 * The words of the earned title it wears (./earned-titles); "" for none. Not
	 * those of a pet title: that is an item of its own and stays with its owner.
	 */
	title: string;
}

/**
 * What shows of a stored pet; null for none and for a species that is no more.
 * An Unusual effect (#1949) takes the place of the small one.
 */
export function petCopyView(
	pet: PetCopy | null | undefined,
	unusual = false
): PetCopyView | null {
	const species = pet ? petSpecies(pet.species) : null;
	if (!(pet && species)) {
		return null;
	}
	const { genes } = pet;
	const level = petLevel(pet.xp ?? 0);
	const perks = Object.entries(petPerks(genes, level, "fed")) as [
		PetPerk,
		number,
	][];
	return {
		born: new Date(pet.born).toISOString(),
		colour: petColour(genes, species),
		effect: unusual ? "" : petEffect(genes),
		gender: petGender(pet),
		generation: pet.generation ?? 1,
		grownAt: pet.grownAt ? new Date(pet.grownAt).toISOString() : null,
		hunger: petHunger(pet.food),
		level,
		litters: pet.litters ?? 0,
		mood: petMood(genes),
		name: pet.name ?? "",
		parents: [...(pet.parents ?? [])],
		perks: perks.map(([key, tenths]) => ({ key, tenths })),
		rarity: petRarity(genes),
		restsUntil: pet.restsUntil ? new Date(pet.restsUntil).toISOString() : null,
		size: petSize(genes, species),
		skin: petSkin(genes, species),
		species: species.id,
		speciesName: species.name,
		stats: petBattleStats(pet),
		title: wornEarnedTitle({ ...pet, xp: pet.xp ?? 0 })?.text ?? "",
	};
}
