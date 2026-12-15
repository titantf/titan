// The transfer core: the only code that moves a birthday gift's items.
//
//   send    sender's inventory rows -> gift.items    (item gateway: locked)
//   open    gift.items -> receiver's inventory       (item gateway: traded)
//   return  gift.items -> sender's inventory         (item gateway: unlocked)
//
// Items move through the gateway's parcel path (the one Secret Santa uses),
// so every move writes its item history in the caller's transaction, and a
// copy is in exactly one inventory or one wrapped gift. What may go in was
// decided by ./rules.ts `assertGiftContents`, and whether the two accounts
// may trade at all by ./rules.ts `assertGiftTransfer`; the moves here guard
// ownership, favourite and slot again on the write itself. Held items (a
// game, a giveaway, a bank) are not inventory rows, so they can never be
// picked. Gifts never carry currency.
import { pruneLoadout } from "../inventory";
import {
	unwrapFromParcel,
	type WrappedCopy,
	wrapInParcel,
} from "../inventory/item-gateway-parcel";
import { PLAIN_COPY_FILTER } from "../market/tradable";
import {
	type GiftDoc,
	giftError,
	giftRef,
	type Id,
	type ObjectId,
	type Session,
} from "./common";
import type { CheckedContents } from "./rules";

/**
 * Take the checked copies out of the sender's inventory into gift `giftId`,
 * in the caller's transaction (all or nothing).
 */
export async function takeItems(
	senderId: Id,
	checked: CheckedContents,
	giftId: ObjectId,
	session: Session
): Promise<WrappedCopy[]> {
	// Guarded again on the move itself: a copy traded, favourited or equipped
	// since the check is not taken, and the whole gift is refused.
	const wrapped = await wrapInParcel(
		senderId,
		checked.ids,
		giftRef(giftId),
		session,
		PLAIN_COPY_FILTER
	);
	if (!wrapped) {
		throw giftError(
			409,
			"ITEM_UNAVAILABLE",
			"One of these items is no longer in your inventory."
		);
	}
	// Wrapped items leave the inventory: unequip the last copies.
	await pruneLoadout(senderId, {
		itemIds: checked.rows.map((r) => r.itemId),
		session,
	});
	return wrapped;
}

/**
 * Hand a gift's items to `to`: the receiver when it is opened, the sender
 * when it is returned. The caller has already moved the gift out of
 * `wrapped` with a conditional update (its guard), so this runs once per gift.
 */
export async function giveContents(
	gift: GiftDoc,
	to: { steamId: string; userId: Id },
	session: Session
): Promise<void> {
	if (gift.items.length === 0) {
		return;
	}
	await unwrapFromParcel(
		gift.items,
		gift.senderId,
		to,
		giftRef(gift._id),
		session
	);
}
