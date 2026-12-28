// Letting a pet go for good (#3610). It is not deleted: it waits, with its name,
// level and family, until it turns up on a game server, and the first player
// who wins it over keeps it (./strays.ts). Its last owner may win it back.
import { PET_SLOT_ID } from "@hype/contracts/pets";
import { petRarity } from "@hype/contracts/pets/genes";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	PetStrayModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { tradedCopies } from "../auto-slot-rules";
import { InventoryError, itemNotFound } from "../errors";
import { holdItems } from "../holds";
import type { ClientSession, Id, Owner } from "../items";
import { strayHold } from "./strays";
import { PET_ROW_FIELDS, type PetRow } from "./views";
import { livePets } from "./worn";

/** Refuse a pet that is busy: worn in any preset, resting, or in a trade. */
async function assertFree(
	{ userId }: Owner,
	{ _id, pet }: PetRow,
	now: Date,
	session: ClientSession
): Promise<void> {
	const worn = await LoadoutSlotModel.exists({
		inventoryId: _id,
		slot: PET_SLOT_ID,
		userId,
	}).session(session);
	if (worn) {
		throw new InventoryError(
			409,
			"PET_WORN",
			"You wear this pet in one of your loadouts. Take it off first."
		);
	}
	if (pet.restsUntil && new Date(pet.restsUntil) > now) {
		throw new InventoryError(
			409,
			"RESTING",
			"This pet still rests from its last litter."
		);
	}
	if ((await tradedCopies(userId, session)).has(String(_id))) {
		throw new InventoryError(
			409,
			"PET_IN_TRADE",
			"This pet is in an open trade offer or trade post. Close it first."
		);
	}
}

/** Release one pet; the answer is its id. A favourite and a listed pet stay. */
export function releasePet(owner: Owner, petId: Id): Promise<string> {
	return withTransaction(async (session) => {
		const row = await InventoryItemModel.findOne(
			livePets({ _id: petId, userId: owner.userId }),
			PET_ROW_FIELDS,
			{ session }
		).lean<PetRow>();
		if (!row) {
			throw itemNotFound();
		}
		const now = new Date();
		await assertFree(owner, row, now, session);
		const _id = new mongoose.Types.ObjectId();
		await holdItems(owner.userId, [row._id], strayHold(_id), session);
		await PetStrayModel.create(
			[
				{
					_id,
					kind: "abandoned",
					pet: row.pet,
					rarity: petRarity(row.pet.genes),
					releasedAt: now,
					releasedBy: owner.userId,
					state: "waiting",
					waitsSince: now,
					...(typeof row.unusual === "number" ? { unusual: row.unusual } : {}),
				},
			],
			{ session }
		);
		return String(row._id);
	});
}
