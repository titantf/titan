// slot_item.php: move an owned item into the collection book (+XP by rarity).
import type { SlotResult } from "@hype/contracts/inventory";
import { CollectionSlotModel, ProfileModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { recordXpDay } from "../core/xp-day";
import { addSeasonXp } from "../progression/seasons/xp";

import { toItemDefView } from "./catalog";
import { COLLECTION_REWARDS } from "./collection-data";
import { InventoryError } from "./errors";
import type { Id, Owner } from "./items";
import { consumeAndRelease, loadOwned } from "./items";

/** slot_item.php: permanently move an item into the collection book (+XP by rarity). */
export function slotIntoCollection(
	owner: Owner,
	inventoryId: Id
): Promise<SlotResult> {
	return withTransaction(async (session) => {
		const { item } = await loadOwned(owner, inventoryId, session);
		const already = await CollectionSlotModel.exists({
			itemId: item._id,
			userId: owner.userId,
		}).session(session);
		if (already) {
			throw new InventoryError(
				409,
				"ALREADY_COLLECTED",
				"This item is already in your collection book."
			);
		}
		await consumeAndRelease(owner, inventoryId, item._id, session, {
			event: "used",
			via: "collection",
		});
		await CollectionSlotModel.create(
			[{ itemId: item._id, steamId: owner.steamId, userId: owner.userId }],
			{ session }
		);
		const reward = COLLECTION_REWARDS[item.quality ?? ""] ?? 0;
		if (reward > 0) {
			await ProfileModel.updateOne(
				{ userId: owner.userId },
				{ $inc: { score: reward } },
				{ session }
			);
			await recordXpDay(owner.steamId, reward, session);
			await addSeasonXp({
				now: new Date(),
				session,
				steamId: owner.steamId,
				userId: owner.userId,
				xp: reward,
			});
		}
		return { item: toItemDefView(item), reward };
	});
}
