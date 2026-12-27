// A wrapped gift goes back to its sender, in one transaction: the gift moves
// from `wrapped` to `returned` with a conditional update (so it is returned
// or opened, never both), and its items go back through ./contents.ts
// (item history `unlocked`).
//
// Two causes:
//   staff         a mod returns a gift from the staff log, with a reason
//                 (written to the staff audit log in the same transaction);
//   account_gone  the receiver's account no longer exists. The site has no
//                 account deletion flow (Better Auth's /delete-user and
//                 /admin/* are blocked), so instead of a deletion hook the
//                 hourly birthday job sweeps wrapped gifts whose receiver has
//                 no User row (`returnOrphanedGifts`), whatever removed it.
// An opened gift is the receiver's: it is never taken back here.
import type { BirthdayGiftReturnReason } from "@hype/contracts/birthday-gifts";
import { BirthdayGiftModel, UserModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { logStaffAction, type StaffActor } from "../admin/logs";
import {
	type GiftDoc,
	giftError,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";
import { giveContents } from "./contents";

/** Gifts the sweep reads per batch. */
const SWEEP_BATCH = 200;

interface SweepRow {
	_id: ObjectId;
	receiverId: ObjectId;
	senderId: ObjectId;
}

/**
 * Return the wrapped gift `giftId` to its sender inside `session`. Null when
 * it is not wrapped any more (opened, or returned already): nothing moves.
 */
export async function returnGift(
	giftId: ObjectId,
	reason: BirthdayGiftReturnReason,
	now: Date,
	session: Session,
	staff?: { id: string; note: string }
): Promise<GiftDoc | null> {
	const gift = await BirthdayGiftModel.findOneAndUpdate(
		{ _id: giftId, state: "wrapped" },
		{
			$set: {
				returnedAt: now,
				returnedReason: reason,
				state: "returned",
				...(staff
					? { returnedById: toObjectId(staff.id), returnedNote: staff.note }
					: {}),
			},
		},
		{ returnDocument: "after", session }
	).lean<GiftDoc>();
	if (!gift) {
		return null;
	}
	await giveContents(
		gift,
		{ steamId: gift.senderSteamId, userId: gift.senderId },
		session
	);
	return gift;
}

/** A mod returns a wrapped gift to its sender, with a reason. */
export function staffReturnGift(
	actor: StaffActor,
	giftId: string,
	reason: string,
	now: Date
): Promise<void> {
	return withTransaction(async (session) => {
		const gift = await returnGift(toObjectId(giftId), "staff", now, session, {
			id: String(actor.id),
			note: reason,
		});
		if (!gift) {
			const exists = await BirthdayGiftModel.exists({
				_id: toObjectId(giftId),
			}).session(session);
			throw exists
				? giftError(
						409,
						"NOT_WRAPPED",
						"Only a gift that is still wrapped can be returned."
					)
				: giftError(404, "GIFT_NOT_FOUND", "There is no such gift.");
		}
		await logStaffAction(
			actor,
			`returned birthday gift ${giftId} from ${gift.senderSteamId} to ${gift.receiverSteamId} back to its sender (${reason})`,
			{ session }
		);
	});
}

/**
 * Return every wrapped gift whose receiver's account is gone, one
 * transaction per gift so a failed one is tried again on the next run.
 */
export async function returnOrphanedGifts(
	now: Date,
	signal?: AbortSignal
): Promise<{ failed: number; returned: number }> {
	let returned = 0;
	let failed = 0;
	let after: ObjectId | null = null;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: batched sweep over wrapped gifts
		const batch: SweepRow[] = await BirthdayGiftModel.find(
			{ state: "wrapped", ...(after ? { _id: { $lt: after } } : {}) },
			{ receiverId: 1, senderId: 1 }
		)
			.sort({ state: 1, _id: -1 })
			.limit(SWEEP_BATCH)
			.lean<SweepRow[]>();
		if (batch.length === 0 || signal?.aborted) {
			break;
		}
		after = batch.at(-1)?._id ?? null;
		const alive = new Set(
			(
				await UserModel.find(
					{ _id: { $in: batch.flatMap((g) => [g.receiverId, g.senderId]) } },
					{ _id: 1 }
				).lean<{ _id: ObjectId }[]>()
			).map((u) => String(u._id))
		);
		for (const gift of batch) {
			// Receiver still here: theirs to open. Sender gone too: nobody
			// to return it to, so it stays wrapped for staff to look at.
			if (
				alive.has(String(gift.receiverId)) ||
				!alive.has(String(gift.senderId))
			) {
				continue;
			}
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one small transaction per gift keeps the sweep safe to repeat
				const done = await withTransaction((session) =>
					returnGift(gift._id, "account_gone", now, session)
				);
				returned += done ? 1 : 0;
			} catch (error) {
				// Left wrapped: the next run tries again.
				failed += 1;
				logEvent(
					"warn",
					{ action: "birthday.return_failed", giftId: String(gift._id) },
					error
				);
			}
		}
	}
	return { failed, returned };
}
