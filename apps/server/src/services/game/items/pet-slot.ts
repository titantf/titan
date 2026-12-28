// The Pet slot of the game's loadout (#1608): the usual fields of a slot and
// `pet`, what makes this copy the pet it is, with its hunger already in the
// perks and the player skin it is shown as (#366), as long as its owner may use
// that skin. The plugin only shows what is here.
import { PET_SLOT_ID, PET_SLOT_KEY, type PetCopy } from "@hype/contracts/pets";
import { isPetBirthday } from "@hype/contracts/pets/age";
import type { PetTitleView } from "@hype/contracts/pets/api";
import { petBattleStats } from "@hype/contracts/pets/battle-stats";
import { petHunger } from "@hype/contracts/pets/care";
import { petGender } from "@hype/contracts/pets/gender";
import {
	petColour,
	petEffect,
	petMood,
	petSize,
	petSkin,
} from "@hype/contracts/pets/genes";
import { petLevel, petPerks } from "@hype/contracts/pets/perks";
import { petSpecies } from "@hype/contracts/pets/species";
import {
	unusualGameSpec,
	unusualView,
} from "@hype/contracts/unusual-effect-list";
import { GameCosmeticsModel, InventoryItemModel } from "@hype/db";
import {
	type LoadoutSlotView,
	type PetSlot,
	petLook,
} from "@hype/game-contract";

import { isPlusActive } from "../../core/badges";
import { wornPetTitles } from "../../inventory/pets/title-views";
import { NOT_WRAPPED } from "../../inventory/wrapped";
import type { ObjectId } from "../core/types";

interface PetRow {
	_id: ObjectId;
	pet: PetCopy;
	/** Effect id of an Unusual pet (#1949). */
	unusual?: number | null;
}

/**
 * What the game shows of a pet copy; null for a species that is no more. An
 * Unusual pet has no small effect: the slot itself carries the effect it has.
 * A pet has one effect, so its own goes before that of an Unusual title, and
 * that one before the small effect of its genes (#1949).
 */
export function petSlotView(
	{ _id, pet, unusual }: PetRow,
	title?: PetTitleView
): PetSlot | null {
	const species = petSpecies(pet.species);
	if (!species) {
		return null;
	}
	const level = petLevel(pet.xp);
	const hunger = petHunger(pet.food);
	const isUnusual = unusualView(unusual) !== null;
	const titleEffect = isUnusual
		? ""
		: (unusualGameSpec(title?.unusual?.id) ?? "");
	return {
		birthday: isPetBirthday(new Date(pet.born), new Date()),
		born: Math.floor(new Date(pet.born).getTime() / 1000),
		colour: petColour(pet.genes, species),
		copy: String(_id),
		effect: isUnusual || titleEffect ? "" : petEffect(pet.genes),
		gender: petGender(pet),
		grownAt: pet.grownAt
			? Math.ceil(new Date(pet.grownAt).getTime() / 1000)
			: 0,
		hunger,
		level,
		mood: petMood(pet.genes),
		name: pet.name,
		perks: petPerks(pet.genes, level, hunger),
		size: petSize(pet.genes, species),
		skin: petSkin(pet.genes, species),
		species: species.id,
		stats: petBattleStats(pet),
		title: title?.text ?? "",
		titleColour: title?.colour ?? "",
		titleEffect,
	};
}

/** The Unusual effect of a pet, in the fields every slot has for one (#1449). */
function unusualFields({
	unusual,
}: PetRow): Pick<LoadoutSlotView, "unusual" | "unusualName"> {
	const spec = unusualGameSpec(unusual);
	const name = unusualView(unusual)?.name;
	return spec && name ? { unusual: spec, unusualName: name } : {};
}

/**
 * Number of the look a player picked for their pet; undefined for its own look
 * and for a Titan+ skin while they have no Titan+. The pick stays stored, so it
 * is back with the next Titan+.
 */
async function pickedLook(
	userId: ObjectId,
	plusUntil: Date | null | undefined
): Promise<number | undefined> {
	const doc = await GameCosmeticsModel.findOne(
		{ userId },
		{ petLook: 1 }
	).lean<{ petLook?: string }>();
	const look = petLook(doc?.petLook);
	return look && (!look.plus || isPlusActive(plusUntil))
		? look.species
		: undefined;
}

/**
 * Put the worn pet on its slot, or take the slot out when the copy that was
 * picked is gone, wrapped or no pet: no other copy stands in for it.
 */
export async function addWornPet(
	userId: ObjectId,
	rows: readonly { inventoryId?: ObjectId | null; slot: number }[],
	bySlot: Map<string, LoadoutSlotView>,
	plusUntil: Date | null | undefined
): Promise<void> {
	const view = bySlot.get(PET_SLOT_KEY);
	if (!view) {
		return;
	}
	bySlot.delete(PET_SLOT_KEY);
	const picked = rows.find((row) => row.slot === PET_SLOT_ID)?.inventoryId;
	if (!picked) {
		return;
	}
	const copy = await InventoryItemModel.findOne(
		{ _id: picked, pet: { $ne: null }, userId, ...NOT_WRAPPED },
		{ pet: 1, unusual: 1 }
	).lean<PetRow>();
	if (!copy) {
		return;
	}
	const titles = await wornPetTitles(userId, [copy]);
	const pet = petSlotView(copy, titles.get(String(copy._id)));
	if (pet) {
		const look = await pickedLook(userId, plusUntil);
		bySlot.set(PET_SLOT_KEY, {
			...view,
			...unusualFields(copy),
			pet: look ? { ...pet, look } : pet,
		});
	}
}
