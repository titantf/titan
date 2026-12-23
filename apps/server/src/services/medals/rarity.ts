// The rarity of the medals players already hold (#1478). A medal is one store
// item that every copy points at, so its rarity changes in one place: the
// copies, their serials and the grants are never touched, nothing is given
// again and nobody is told. The rarities are the contract's
// (@hype/contracts/medal-rarity); a store item that says otherwise is put
// back. Runs with the item upkeep (jobs/pkg-core.ts, every 15 minutes).
import { MEDAL_ITEM_TYPE, MEDAL_ITEMS } from "@hype/contracts/medal-items";
import { MEDAL_RARITIES } from "@hype/contracts/medal-rarity";
import { StoreItemModel } from "@hype/db";

import { invalidateItemCaches } from "../inventory/staff-items/audit";

/** Gives every medal's store item the medal's rarity. Idempotent. */
export async function alignMedalRarities(): Promise<{ updated: number }> {
	const result = await StoreItemModel.bulkWrite(
		MEDAL_RARITIES.map((quality) => ({
			updateMany: {
				filter: {
					medalKey: {
						$in: MEDAL_ITEMS.filter((m) => m.quality === quality).map(
							(m) => m.id
						),
						$type: "string",
					},
					quality: { $ne: quality },
					type: MEDAL_ITEM_TYPE,
				},
				update: { $set: { quality } },
			},
		}))
	);
	if (result.modifiedCount > 0) {
		invalidateItemCaches();
	}
	return { updated: result.modifiedCount };
}
