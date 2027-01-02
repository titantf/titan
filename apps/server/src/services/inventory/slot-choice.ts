// When the player chose what is in a loadout slot. A game server that was offline
// sends its equips later: one that is older than what is in the slot now must not
// replace it or take it off (as for the preset in use, #6165).
import { isMiniHatSlot, MINI_HAT_SLOT_IDS } from "@hype/contracts/mini-hats";
import { otherNameTagSlot } from "@hype/contracts/name-tags";
import { LoadoutSlotModel, type mongoose } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

interface Copy {
	_id: ObjectId;
	itemId: ObjectId;
}

/**
 * Where this copy comes off when it goes into `slot` of the same preset: one
 * name tag is never in both name tag slots, and one mini hat copy (#1998) never
 * in two of the six hat slots. Null for every other slot.
 */
export function partnerSlots(slot: number, copy: Copy) {
	if (isMiniHatSlot(slot)) {
		const others = MINI_HAT_SLOT_IDS.filter((one) => one !== slot);
		return { inventoryId: copy._id, slot: { $in: others } };
	}
	const other = otherNameTagSlot(slot);
	return other === null ? null : { itemId: copy.itemId, slot: other };
}

/** A slot with the slots a copy in it comes off from (`partnerSlots`). */
export function slotGroup(slot: number): readonly number[] {
	if (isMiniHatSlot(slot)) {
		return MINI_HAT_SLOT_IDS;
	}
	const other = otherNameTagSlot(slot);
	return other === null ? [slot] : [slot, other];
}

/**
 * A choice made after `at`. The game stamps whole seconds, so a choice on the
 * website within that second is not newer than it (#1166).
 */
export const chosenAfter = (at: Date) => ({
	$gte: new Date(at.getTime() + 1000),
});

/**
 * Whether the player put something else in this slot after `at`, or put `copy`
 * in a slot that it would come off from.
 */
export async function isChosenAfter(
	userId: ObjectId,
	{ copy, layer, slot }: { copy?: Copy; layer: number; slot: number },
	at: Date,
	session: mongoose.ClientSession
): Promise<boolean> {
	const partner = copy ? partnerSlots(slot, copy) : null;
	const newer = await LoadoutSlotModel.exists({
		$or: partner ? [{ slot }, partner] : [{ slot }],
		chosenAt: chosenAfter(at),
		preset: layer,
		userId,
	}).session(session);
	return newer !== null;
}
