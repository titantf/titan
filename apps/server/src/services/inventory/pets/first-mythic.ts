// The title of the first Mythic pet a player hatches (#1949). The item history
// tells whether there was one before, also when that pet is long gone.
import { BRED_VIA } from "@hype/contracts/item-history";
import { PET_ITEM_TYPE, type PetCopy } from "@hype/contracts/pets";
import type { PetEarnedTitleKey } from "@hype/contracts/pets/earned-titles";
import type { PetRarity } from "@hype/contracts/pets/genes";
import { ItemHistoryModel, type mongoose, StoreItemModel } from "@hype/db";

import type { ClientSession, Id } from "../items";

const FIRST_MYTHIC: PetEarnedTitleKey = "first-mythic";

/**
 * What a pet that hatches now has earned already. Call it before the pet is
 * granted, in the same transaction.
 */
export async function earnedAtHatch(
	userId: Id,
	rarity: PetRarity,
	session: ClientSession
): Promise<Pick<PetCopy, "earned">> {
	if (rarity !== "Mythic") {
		return {};
	}
	const mythics = (await StoreItemModel.distinct(
		"_id",
		{ quality: "Mythic", type: PET_ITEM_TYPE },
		{ session }
	)) as mongoose.Types.ObjectId[];
	const before = await ItemHistoryModel.exists({
		// From a Pet Egg, or from the egg of two pets (#3775).
		$or: [{ origin: "chest" }, { origin: "craft", via: BRED_VIA }],
		event: "created",
		itemId: { $in: mythics },
		toUserId: userId,
	}).session(session);
	return before ? {} : { earned: [FIRST_MYTHIC] };
}
