// The receiver unwraps a present, in one transaction: the gift moves from
// `wrapped` to `opened` with a conditional update (the guard: two opens at
// once, or a double click, find it wrapped only once), the trade transfer
// check runs for both accounts (./rules.ts `assertGiftTransfer`: a ban on
// either side since the send keeps it wrapped), its items go to the
// receiver (./contents.ts), the items are recorded in the found inbox as a
// gift from the sender (seen: the player just watched the unwrap) and the
// sender is told. A gift never expires and is never opened for the player.
import type { BirthdayGift } from "@hype/contracts/birthday-gifts";
import { BirthdayGiftModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { loadProfileCards } from "../core/user-cards";
import { recordFound } from "../inventory/found/record";
import {
	type GiftActor,
	type GiftDoc,
	giftError,
	type Id,
	type Session,
	toObjectId,
} from "./common";
import { giveContents } from "./contents";
import { birthdayNotify, openedNotice } from "./notices";
import { assertGiftTransfer } from "./rules";
import { giftDto } from "./views";

/** Record the opened items in the receiver's found inbox (already seen). */
async function recordOpened(
	gift: GiftDoc,
	receiver: { steamId: string; userId: Id },
	senderName: string,
	now: Date,
	session: Session
): Promise<void> {
	if (gift.items.length === 0) {
		return;
	}
	await recordFound(
		{
			from: { name: senderName, userId: gift.senderId },
			method: "gift",
			recipients: [
				{
					refs: gift.items.map((copy) => ({
						id: String(copy.inventoryItemId),
						itemId: copy.itemId,
						kind: "item" as const,
					})),
					steamId: receiver.steamId,
					userId: receiver.userId,
				},
			],
			seenOn: "web",
		},
		session,
		now
	);
}

/**
 * `actor` unwraps their gift `giftId`. Opening a gift that is already open
 * returns it as it is (nothing moves a second time).
 */
export async function openGift(
	actor: GiftActor,
	giftId: string,
	now: Date
): Promise<BirthdayGift> {
	const receiverId = toObjectId(actor.userId);
	return await withTransaction(async (session) => {
		const gift = await BirthdayGiftModel.findOneAndUpdate(
			{ _id: toObjectId(giftId), receiverId, state: "wrapped" },
			{ $set: { openedAt: now, state: "opened" } },
			{ returnDocument: "after", session }
		).lean<GiftDoc>();
		if (!gift) {
			const current = await BirthdayGiftModel.findOne(
				{ _id: toObjectId(giftId), receiverId },
				null,
				{ session }
			).lean<GiftDoc>();
			if (!current) {
				throw giftError(404, "GIFT_NOT_FOUND", "There is no such present.");
			}
			if (current.state === "returned") {
				throw giftError(
					409,
					"GIFT_RETURNED",
					"This present went back to its sender."
				);
			}
			return giftDto(current, "received", session);
		}
		const receiver = { steamId: actor.steamId, userId: receiverId };
		// Refused: the transaction rolls back and the present stays wrapped.
		await assertGiftTransfer({
			actor: receiver,
			counterpart: { steamId: gift.senderSteamId, userId: gift.senderId },
			now,
			session,
			step: "open",
		});
		await giveContents(gift, receiver, session);
		const cards = await loadProfileCards([gift.senderId], { session });
		const senderName = cards.get(String(gift.senderId))?.name || "A friend";
		await recordOpened(gift, receiver, senderName, now, session);
		await birthdayNotify(
			[
				openedNotice({
					giftId: gift._id,
					receiver: { name: actor.name, userId: receiverId },
					senderId: gift.senderId,
				}),
			],
			session
		);
		return giftDto(gift, "received", session);
	});
}
