// Pets that can leave the bag for a while: for an expedition (#3612) or for a
// stadium (#3613). Both ask for the same things, so they are checked here.
import { isBabyPet } from "@hype/contracts/pets/age";
import { shownPetFood } from "@hype/contracts/pets/care";
import { InventoryItemModel } from "@hype/db";

import { tradedCopies } from "../auto-slot-rules";
import { InventoryError, itemNotFound } from "../errors";
import type { ClientSession, Id } from "../items";
import { isNumbered, type NumberedPet } from "./bred-pets";
import { PET_ROW_FIELDS, type PetRow } from "./views";
import { livePets } from "./worn";

/**
 * These pets of `userId`, in the order asked for: grown up, with `need` food
 * and in no open trade. Refused when one of them is not. The food counts as the
 * site shows it: a pet that has played has 59.4 stored and shows 60.
 */
export async function readyPets(
	userId: Id,
	petIds: readonly string[],
	need: number,
	now: Date,
	session: ClientSession
): Promise<NumberedPet[]> {
	const ids = [...new Set(petIds)];
	const rows = await InventoryItemModel.find(
		livePets({ _id: { $in: ids }, userId }),
		PET_ROW_FIELDS,
		{ session }
	).lean<PetRow[]>();
	const byId = new Map(rows.map((row) => [String(row._id), row]));
	const pets = ids.flatMap((id) => {
		const row = byId.get(id);
		return row && isNumbered(row) ? [row] : [];
	});
	if (pets.length === 0 || pets.length !== petIds.length) {
		throw itemNotFound();
	}
	if (pets.some(({ pet }) => isBabyPet(pet.grownAt, now))) {
		throw new InventoryError(409, "BABY", "A baby is too young for this.");
	}
	if (pets.some(({ pet }) => shownPetFood(pet.food) < need)) {
		throw new InventoryError(
			409,
			"TOO_HUNGRY",
			`Each pet needs ${need} food for this. Feed them first.`
		);
	}
	const traded = await tradedCopies(userId, session);
	if (pets.some(({ _id }) => traded.has(String(_id)))) {
		throw new InventoryError(
			409,
			"PET_IN_TRADE",
			"One of these pets is in an open trade offer or trade post. Close it first."
		);
	}
	return pets;
}
