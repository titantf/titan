// Cancelling the event: the event flips to `cancelled`, then every wrapped
// parcel goes back to its giver. Staff (root) can cancel until parcels can be
// opened; the match job cancels on its own path when too few confirmed.
import {
	SecretSantaEntryModel,
	SecretSantaEventModel,
	SecretSantaParcelModel,
	SecretSantaThreadModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { EntryDoc, EventDoc, ObjectId, Session } from "./common";
import { santaNotify } from "./common";
import { returnParcel } from "./parcels";

/**
 * Cancel the event (staff, or the match job through its own path). The event
 * flips and every entry is bumped in one transaction, which makes wraps in
 * flight conflict; then each wrapped parcel goes back to its giver in its own
 * transaction. Safe to run again: it only returns what is still wrapped.
 */
export async function cancelEvent(
	eventId: ObjectId,
	reason: string,
	now: Date,
	{
		cancelledById,
		beforeCommit,
	}: {
		beforeCommit?: (session: Session, event: EventDoc) => Promise<void>;
		cancelledById?: string;
	} = {}
): Promise<{ cancelled: boolean; returned: number }> {
	const cancelled = await withTransaction(async (session) => {
		const event = await SecretSantaEventModel.findOneAndUpdate(
			// Not once parcels can be opened: an opened gift cannot come back.
			{ _id: eventId, opensAt: { $gt: now }, status: "active" },
			{
				$set: {
					cancelledAt: now,
					...(cancelledById ? { cancelledById } : {}),
					cancelReason: reason,
					status: "cancelled",
				},
			},
			{ returnDocument: "after", session }
		).lean<EventDoc>();
		if (!event) {
			return false;
		}
		await SecretSantaEntryModel.updateMany(
			{ eventId },
			{ $inc: { rev: 1 } },
			{ session }
		);
		await SecretSantaThreadModel.updateMany(
			{ closedAt: null, eventId },
			{ $set: { closedAt: now } },
			{ session }
		);
		const entries = await SecretSantaEntryModel.find(
			{ eventId, state: { $in: ["joined", "confirmed", "matched"] } },
			{ userId: 1 },
			{ session }
		).lean<Pick<EntryDoc, "userId">[]>();
		await santaNotify(
			entries.map((e) => ({
				message: `Secret Santa ${event.year} was cancelled. If you had wrapped a gift, its items are back in your inventory.`,
				recipientId: e.userId,
				title: "Secret Santa cancelled",
				type: "santa.cancelled",
			})),
			session
		);
		await beforeCommit?.(session, event);
		return true;
	});
	const returned = await returnWrappedParcels(eventId, now);
	return { cancelled, returned };
}

/** Send every still-wrapped parcel of a cancelled event back to its giver. */
export async function returnWrappedParcels(
	eventId: ObjectId,
	now: Date
): Promise<number> {
	const isCancelled = await SecretSantaEventModel.exists({
		_id: eventId,
		status: "cancelled",
	});
	if (!isCancelled) {
		return 0;
	}
	const wrapped = await SecretSantaParcelModel.find(
		{ eventId, state: "wrapped" },
		{ _id: 1 }
	).lean<{ _id: ObjectId }[]>();
	let returned = 0;
	for (const { _id } of wrapped) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per parcel keeps the sweep idempotent
		const done = await withTransaction((session) =>
			returnParcel(_id, "cancelled", now, session)
		);
		returned += done ? 1 : 0;
	}
	return returned;
}
