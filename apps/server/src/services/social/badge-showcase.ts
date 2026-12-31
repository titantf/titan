// The Badge Showcase card of a profile: the badge in the player's loadout.
import type { FeaturedItem } from "@hype/contracts/featured-items";
import { InventoryItemModel, LoadoutSlotModel, type mongoose } from "@hype/db";

import { type CopiesShown, storedItems, withOwnCopies } from "./featured-items";

/** Badge showcase loadout slot (legacy store_loadout loadoutid = 10). */
const BADGE_SLOT = 10;

/** `copies`: with what their copy has, as `featuredItems` says it. */
export async function badgeShowcase(
	userId: mongoose.Types.ObjectId,
	preset: number,
	copies: CopiesShown
): Promise<FeaturedItem | null> {
	const slot = await LoadoutSlotModel.findOne({
		preset,
		slot: BADGE_SLOT,
		userId,
	})
		.select("inventoryId itemId")
		.lean();
	if (!slot?.itemId) {
		return null;
	}
	// Only show a badge the player still owns (a sold/traded badge stays in the slot until pruned).
	const [has, [badge]] = await Promise.all([
		InventoryItemModel.exists({ itemId: slot.itemId, userId }),
		storedItems([slot.itemId]),
	]);
	if (!(has && badge)) {
		return null;
	}
	const [own = badge] = copies
		? await withOwnCopies(userId, [badge], { copies, picked: slot.inventoryId })
		: [];
	return own;
}
