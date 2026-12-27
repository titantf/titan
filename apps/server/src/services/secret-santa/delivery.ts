// Delivery: a wrapped parcel's items move to the recipient's inventory, once.
// By hand from opening day (`openParcel`), or by the job for parcels nobody
// opened in the open window (`autoDeliver`). See ./parcels.ts for the rules
// every item move follows.
import { PRESENT_NAME } from "@hype/contracts/gift-wrap";
import {
	ProfileModel,
	SecretSantaEventModel,
	SecretSantaParcelModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { assertNotTradeBanned, tradeBannedAmong } from "../core/trade-bans";
import { loadProfileCards } from "../core/user-cards";
import { storeCatalog } from "../inventory/catalog-cache";
import { itemRefOf } from "../social/held-items";
import { shareSantaGift } from "../social/moment-events-more";
import {
	type EventDoc,
	type ObjectId,
	type ParcelDoc,
	type SantaActor,
	SantaError,
	type Session,
	santaNotify,
} from "./common";
import { putRows, returnParcel, trySettle } from "./parcels";
import { requireEvent } from "./schedule";

/**
 * The opened gift is a moment for the feed (#1739), unless the giver kept it
 * off. Not for a gift that was delivered: nobody opened that one. A present
 * inside stays a present: the post never says what is in it.
 */
async function shareGift(
	parcel: ParcelDoc,
	recipientId: ObjectId,
	now: Date,
	session: Session
): Promise<void> {
	if (parcel.offFeed) {
		return;
	}
	const catalog = await storeCatalog(
		parcel.items.map(({ itemId }) => String(itemId))
	);
	const items = parcel.items.map(({ itemId, wrap }) => ({
		...itemRefOf({ itemId, wrap }),
		name: wrap
			? PRESENT_NAME
			: (catalog.get(String(itemId))?.name ?? "An item"),
	}));
	await shareSantaGift(recipientId, parcel._id, items, { now, session });
}

/** Move a wrapped parcel's items to its recipient. Null when it was not wrapped. */
async function deliver(
	filter: Record<string, unknown>,
	now: Date,
	auto: boolean,
	session: Session
): Promise<ParcelDoc | null> {
	const parcel = await SecretSantaParcelModel.findOneAndUpdate(
		// `filter` last: openParcel's own recipientId must win over the default.
		{ live: true, recipientId: { $ne: null }, state: "wrapped", ...filter },
		{ $set: { autoDelivered: auto, openedAt: now, state: "opened" } },
		{ returnDocument: "after", session }
	).lean<ParcelDoc>();
	if (!parcel?.recipientId) {
		return null;
	}
	const { recipientId } = parcel;
	const cards = await loadProfileCards([recipientId, parcel.santaId], {
		session,
	});
	const recipient = cards.get(String(recipientId));
	if (!recipient) {
		throw new SantaError(
			409,
			"RECIPIENT_GONE",
			"The recipient has no profile."
		);
	}
	await putRows(
		parcel,
		{ steamId: recipient.steamId, userId: recipientId },
		session
	);
	if (!auto) {
		await shareGift(parcel, recipientId, now, session);
	}
	// From here on the Santa is no secret: the recipient has the gift.
	const santaName = cards.get(String(parcel.santaId))?.name || "A player";
	await santaNotify(
		[
			{
				message: auto
					? `Your Secret Santa gift from ${santaName} was delivered to your inventory.`
					: `You opened your Secret Santa gift from ${santaName}. The items are in your inventory.`,
				recipientId,
				title: "Secret Santa: your gift",
				type: "santa.opened",
			},
			{
				message: auto
					? `Your Secret Santa gift was delivered to ${recipient.name || "your recipient"}.`
					: `${recipient.name || "Your recipient"} opened your Secret Santa gift.`,
				recipientId: parcel.santaId,
				title: auto
					? "Secret Santa: your gift was delivered"
					: "Secret Santa: your gift was opened",
				type: "santa.gift_opened",
			},
		],
		session
	);
	return parcel;
}

/**
 * The recipient opens their parcel, from `opensAt`. Once: a second call (a
 * double click, a retry) finds no wrapped parcel and changes nothing. With a
 * trade ban it stays wrapped until the ban ends or the sweep below.
 */
export function openParcel(actor: SantaActor, now: Date): Promise<void> {
	return withTransaction(async (session) => {
		const event = await requireEvent(now, session);
		// Never before the final match has run: it may still move a recipient.
		if (now.getTime() < event.opensAt.getTime() || !event.finalizedAt) {
			throw new SantaError(
				409,
				"NOT_OPEN_YET",
				"Parcels cannot be opened yet."
			);
		}
		await assertNotTradeBanned(actor, [], now, session);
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
 * One parcel of the sweep: to its recipient, or back to its giver when the
 * recipient has a trade ban or deleted their account. A giver banned since
 * still gives: the recipient did nothing. True when it was delivered.
 */
async function deliverOrReturn(
	parcelId: ObjectId,
	now: Date,
	session: Session
): Promise<boolean> {
	const parcel = await SecretSantaParcelModel.findOne(
		{ _id: parcelId, state: "wrapped" },
		{ recipientId: 1, santaId: 1 },
		{ session }
	).lean<Pick<ParcelDoc, "recipientId" | "santaId">>();
	if (!parcel?.recipientId) {
		return false;
	}
	const [banned] = await tradeBannedAmong(
		[{ userId: parcel.recipientId }],
		now,
		session
	);
	const here = await ProfileModel.exists({
		userId: parcel.recipientId,
	}).session(session);
	if (here && !banned) {
		return Boolean(await deliver({ _id: parcelId }, now, true, session));
	}
	if (await returnParcel(parcelId, "refused", now, session)) {
		await santaNotify(
			[
				{
					message:
						"Your Secret Santa gift could not be delivered, so its items are back in your inventory.",
					recipientId: parcel.santaId,
					title: "Secret Santa: your gift came back",
					type: "santa.refused",
				},
			],
			session
		);
	}
	return false;
}

/**
 * Deliver every parcel still wrapped once the open window is over
 * (`deliverAt`), one transaction per parcel so a late or repeated run is
 * safe. One that fails holds up no other. Marks the event when none is left.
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
		finalizedAt: { $ne: null },
		status: "active",
	}).lean<EventDoc>();
	if (!event) {
		return { delivered: 0, failed: 0 };
	}
	// A parcel with no recipient after the final match (never expected) goes
	// back to its giver rather than blocking the sweep.
	const orphans = await SecretSantaParcelModel.find(
		{ eventId, live: true, recipientId: null, state: "wrapped" },
		{ _id: 1 }
	).lean<{ _id: ObjectId }[]>();
	let delivered = 0;
	let failed = 0;
	for (const { _id } of orphans) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per parcel
		const back = await trySettle(_id, (session) =>
			returnParcel(_id, "solo", now, session)
		);
		failed += back === null ? 1 : 0;
	}
	let after: ObjectId | null = null;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: batched sweep, one transaction per parcel
		const due: { _id: ObjectId }[] = await SecretSantaParcelModel.find(
			{
				eventId,
				recipientId: { $ne: null },
				state: "wrapped",
				...(after ? { _id: { $gt: after } } : {}),
			},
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
			// biome-ignore lint/performance/noAwaitInLoops: one small transaction per parcel keeps the sweep idempotent
			const done = await trySettle(_id, (session) =>
				deliverOrReturn(_id, now, session)
			);
			delivered += done ? 1 : 0;
			// Left wrapped: the next run tries again, and the event stays unmarked.
			failed += done === null ? 1 : 0;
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
