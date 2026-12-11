// Delivery: a wrapped parcel's items move to the recipient's inventory, once.
// By hand from opening day (`openParcel`), or by the job for parcels nobody
// opened in the open window (`autoDeliver`). See ./parcels.ts for the rules
// every item move follows.
import { SecretSantaEventModel, SecretSantaParcelModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { loadProfileCards } from "../core/user-cards";
import type {
	EventDoc,
	ObjectId,
	ParcelDoc,
	SantaActor,
	Session,
} from "./common";
import { SantaError, santaNotify } from "./common";
import { putRows } from "./parcels";
import { requireEvent } from "./schedule";

/** Move a wrapped parcel's items to its recipient. Null when it was not wrapped. */
async function deliver(
	filter: Record<string, unknown>,
	now: Date,
	auto: boolean,
	session: Session
): Promise<ParcelDoc | null> {
	const parcel = await SecretSantaParcelModel.findOneAndUpdate(
		{ ...filter, live: true, state: "wrapped" },
		{ $set: { autoDelivered: auto, openedAt: now, state: "opened" } },
		{ returnDocument: "after", session }
	).lean<ParcelDoc>();
	if (!parcel) {
		return null;
	}
	const cards = await loadProfileCards([parcel.recipientId, parcel.santaId], {
		session,
	});
	const recipient = cards.get(String(parcel.recipientId));
	if (!recipient) {
		throw new SantaError(
			409,
			"RECIPIENT_GONE",
			"The recipient has no profile."
		);
	}
	await putRows(
		parcel,
		{ steamId: recipient.steamId, userId: parcel.recipientId },
		session
	);
	// From here on the Santa is no secret: the recipient has the gift.
	const santaName = cards.get(String(parcel.santaId))?.name || "A player";
	await santaNotify(
		[
			{
				message: auto
					? `Your Secret Santa gift from ${santaName} was delivered to your inventory.`
					: `You opened your Secret Santa gift from ${santaName}. The items are in your inventory.`,
				recipientId: parcel.recipientId,
				title: "Secret Santa: your gift",
				type: "santa.opened",
			},
			{
				message: auto
					? `Your Secret Santa gift was delivered to ${recipient.name || "your recipient"}.`
					: `${recipient.name || "Your recipient"} opened your Secret Santa gift.`,
				recipientId: parcel.santaId,
				title: "Secret Santa: your gift was opened",
				type: "santa.gift_opened",
			},
		],
		session
	);
	return parcel;
}

/**
 * The recipient opens their parcel, from `opensAt`. Once: a second call (a
 * double click, a retry) finds no wrapped parcel and changes nothing.
 */
export function openParcel(actor: SantaActor, now: Date): Promise<void> {
	return withTransaction(async (session) => {
		const event = await requireEvent(now, session);
		// Never before the re-link: until then a parcel may still point at a
		// player who gave nothing.
		if (now.getTime() < event.opensAt.getTime() || !event.relinkedAt) {
			throw new SantaError(
				409,
				"NOT_OPEN_YET",
				"Parcels cannot be opened yet."
			);
		}
		const filter = { eventId: event._id, recipientId: actor.userId };
		if (await deliver(filter, now, false, session)) {
			return;
		}
		const opened = await SecretSantaParcelModel.exists({
			...filter,
			state: "opened",
		}).session(session);
		if (!opened) {
			throw new SantaError(404, "NO_PARCEL", "There is no parcel for you.");
		}
	});
}

/**
 * Deliver every parcel still wrapped once the open window is over
 * (`deliverAt`), one transaction per parcel so a late or repeated run is
 * safe. Marks the event when none is left.
 */
export async function autoDeliver(
	eventId: ObjectId,
	now: Date,
	signal?: AbortSignal
): Promise<{ delivered: number; failed: number }> {
	const event = await SecretSantaEventModel.findOne({
		_id: eventId,
		deliverAt: { $lte: now },
		deliveredAt: null,
		relinkedAt: { $ne: null },
		status: "active",
	}).lean<EventDoc>();
	if (!event) {
		return { delivered: 0, failed: 0 };
	}
	let delivered = 0;
	let failed = 0;
	let after: ObjectId | null = null;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: batched sweep, one transaction per parcel
		const due: { _id: ObjectId }[] = await SecretSantaParcelModel.find(
			{ eventId, state: "wrapped", ...(after ? { _id: { $gt: after } } : {}) },
			{ _id: 1 }
		)
			.sort({ _id: 1 })
			.limit(200)
			.lean<{ _id: ObjectId }[]>();
		if (due.length === 0 || signal?.aborted) {
			break;
		}
		for (const { _id } of due) {
			after = _id;
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one small transaction per parcel keeps the sweep idempotent
				const done = await withTransaction((session) =>
					deliver({ _id }, now, true, session)
				);
				delivered += done ? 1 : 0;
			} catch {
				// Left wrapped: the next run tries again, and the event stays unmarked.
				failed += 1;
			}
		}
	}
	if (failed === 0 && !signal?.aborted) {
		await SecretSantaEventModel.updateOne(
			{ _id: eventId, deliveredAt: null },
			{ $set: { deliveredAt: now } }
		);
	}
	return { delivered, failed };
}
