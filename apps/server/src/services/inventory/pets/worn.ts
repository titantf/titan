// Which pet a player wears (#1608): the exact copy in the Pet slot of the
// preset they play with. Every read, meal and reward asks here, so they can't
// disagree about which one is worn.
import { PET_SLOT_ID } from "@hype/contracts/pets";
import { PET_SPECIES } from "@hype/contracts/pets/species";
import { classOfLayer } from "@hype/contracts/preset-ids";
import { LoadoutSlotModel, type mongoose, ProfileModel } from "@hype/db";

import type { ClientSession, Id } from "../items";
import { activeLoadoutPreset } from "../name-tags";
import { readPresets, shownLayers } from "../presets/list";
import { NOT_WRAPPED } from "../wrapped";

/** Copies that are pets and can be shown and cared for, narrowed by `only`. */
export const livePets = (
	only: Record<string, unknown>
): Record<string, unknown> => ({
	pet: { $ne: null },
	"pet.species": { $in: [...PET_SPECIES.keys()] },
	...NOT_WRAPPED,
	...only,
});

/** The copy picked in the Pet slot of `preset`, or null. */
export async function pickedPet(
	userId: Id,
	preset: number,
	session?: ClientSession
): Promise<mongoose.Types.ObjectId | null> {
	const row = await LoadoutSlotModel.findOne(
		{ preset, slot: PET_SLOT_ID, userId },
		{ inventoryId: 1 },
		{ session }
	).lean();
	return row?.inventoryId ?? null;
}

/**
 * The copies the game shows from the Pet slot of `preset`, by class: 0 is the
 * one for every class, 1 to 9 the own pick of a class.
 */
export async function shownPets(
	userId: Id,
	preset: number,
	session?: ClientSession
): Promise<Map<number, mongoose.Types.ObjectId>> {
	const { presets } = await readPresets(userId, session);
	const entry = presets.find(({ id }) => id === preset);
	const rows = await LoadoutSlotModel.find(
		{
			preset: { $in: entry ? shownLayers(entry) : [preset] },
			slot: PET_SLOT_ID,
			userId,
		},
		{ inventoryId: 1, preset: 1 },
		{ session }
	).lean();
	const pets = new Map<number, mongoose.Types.ObjectId>();
	for (const row of rows) {
		if (row.inventoryId) {
			pets.set(classOfLayer(row.preset), row.inventoryId);
		}
	}
	return pets;
}

/** The copy picked in the Pet slot of the active preset, or null. */
export async function activePet(
	userId: Id,
	session?: ClientSession
): Promise<mongoose.Types.ObjectId | null> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{ "gameSettings.loadoutPreset": 1 },
		{ session }
	).lean();
	return await pickedPet(
		userId,
		activeLoadoutPreset(profile?.gameSettings),
		session
	);
}
