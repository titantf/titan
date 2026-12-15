// Parcels: with ./delivery.ts the only code that moves Secret Santa items.
//
//   wrap     giver's inventory rows  →  parcel.items        (one transaction)
//   unwrap   parcel.items            →  the giver's rows    (parcel: returned)
//   open     parcel.items            →  recipient's rows    (parcel: opened)
//
// A row is deleted with a conditional delete and re-created with its original
// `_id` by the item gateway (../inventory/item-gateway-parcel.ts, which writes
// the item history and carries the serial and level), and the parcel changes state with a conditional update in the same
// transaction: an item is in exactly one inventory or one wrapped parcel, a
// parcel is delivered or returned once, and a double click, a replay or two
// racing requests cannot copy or lose anything.
import {
	SANTA_CARD_MAX,
	SANTA_GIFT_MAX_ITEMS,
	type SantaGiftInput,
} from "@hype/contracts/secret-santa";
import {
	InventoryItemModel,
	mongoose,
	SecretSantaEntryModel,
	SecretSantaParcelModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { cleanNote } from "../../lib/sanitize";
import { cleanItemName } from "../commerce/items";
import { pruneLoadout } from "../inventory";
import {
	unwrapFromParcel,
	wrapInParcel,
} from "../inventory/item-gateway-parcel";
import { assertTransferAllowed } from "../market/transfer-guard";
import {
	type EntryDoc,
	type EventDoc,
	type Id,
	type ObjectId,
	type ParcelDoc,
	type ParcelItemDoc,
	type SantaActor,
	SantaError,
	type Session,
} from "./common";
import {
	type GiftDef,
	giftValues,
	isCurrencyLike,
	loadGiftDefs,
} from "./gift-rules";
import { requireEvent } from "./schedule";

interface InventoryRow {
	_id: ObjectId;
	favourite?: boolean;
	itemId: ObjectId;
	legacyId?: number | string | null;
	paidPrice?: number | null;
	quantity?: number | null;
}

/** The parcel as the item history names it. */
export const parcelRef = (parcelId: Id) => ({
	id: parcelId,
	type: "SecretSantaParcel",
});

/**
 * Re-create the parcel's rows in `owner`'s inventory (the giver's on a
 * return, the recipient's on delivery), with their original ids, through the
 * item gateway.
 */
export async function putRows(
	parcel: Pick<ParcelDoc, "_id" | "items" | "santaId">,
	owner: { steamId: string; userId: Id },
	session: Session
): Promise<void> {
	await unwrapFromParcel(
		parcel.items,
		parcel.santaId,
		owner,
		parcelRef(parcel._id),
		session
	);
}

/**
 * Give a wrapped parcel back to its giver (unwrap, replace, cancel, nobody
 * to give to). False when it was not wrapped any more: nothing moves.
 */
export async function returnParcel(
	parcelId: ObjectId,
	reason: "unwrapped" | "replaced" | "cancelled" | "solo",
	now: Date,
	session: Session
): Promise<boolean> {
	const parcel = await SecretSantaParcelModel.findOneAndUpdate(
		{ _id: parcelId, live: true, state: "wrapped" },
		{
			$set: { returnedAt: now, returnedReason: reason, state: "returned" },
			$unset: { live: 1 },
		},
		{ returnDocument: "after", session }
	).lean<ParcelDoc>();
	if (!parcel) {
		return false;
	}
	await putRows(
		parcel,
		{ steamId: parcel.santaSteamId, userId: parcel.santaId },
		session
	);
	return true;
}

/** Bump the giver's entry: conflicts with the deadline job and a cancel. */
async function lockEntry(
	event: EventDoc,
	actor: SantaActor,
	session: Session
): Promise<EntryDoc & { recipientId: ObjectId }> {
	const entry = await SecretSantaEntryModel.findOneAndUpdate(
		{ eventId: event._id, state: "matched", userId: actor.userId },
		{ $inc: { rev: 1 } },
		{ returnDocument: "after", session }
	).lean<EntryDoc>();
	if (!entry?.recipientId) {
		throw new SantaError(
			403,
			"NOT_MATCHED",
			"You are not matched with anyone in this event."
		);
	}
	return { ...entry, recipientId: entry.recipientId };
}

const liveParcel = (event: EventDoc, actor: SantaActor, session: Session) =>
	SecretSantaParcelModel.findOne(
		{ eventId: event._id, live: true, santaId: actor.userId },
		null,
		{ session }
	).lean<ParcelDoc>();

/** One item of a gift: not a currency stand-in, and worth MORE than the minimum. */
function assertGiftable(
	def: GiftDef | undefined,
	valueCents: number,
	minCents: number
): void {
	const name = def ? cleanItemName(def.name) : "This item";
	if (!def || isCurrencyLike(def)) {
		throw new SantaError(
			400,
			"ITEM_NOT_GIFTABLE",
			`${name} cannot be given: gift cards, Titan+ passes, EXP packs and refund tickets are not gifts.`
		);
	}
	if (valueCents <= minCents) {
		throw new SantaError(
			400,
			"ITEM_BELOW_MINIMUM",
			`${name} is not worth more than the minimum for one item.`,
			{ minItemValueCents: minCents }
		);
	}
}

/** Validate the chosen copies and take them out of the giver's inventory. */
async function takeItems(
	event: EventDoc,
	actor: SantaActor,
	ids: string[],
	parcelId: ObjectId,
	session: Session
): Promise<ParcelItemDoc[]> {
	const rows = await InventoryItemModel.find(
		{ _id: { $in: ids }, userId: actor.userId },
		null,
		{ session }
	).lean<InventoryRow[]>();
	if (rows.length !== ids.length) {
		throw new SantaError(
			409,
			"ITEM_UNAVAILABLE",
			"One of these items is no longer in your inventory."
		);
	}
	if (rows.some((row) => row.favourite)) {
		throw new SantaError(
			409,
			"FAVOURITE",
			"Favourited items cannot be given. Unfavourite it first."
		);
	}
	const defs = await loadGiftDefs(
		rows.map((r) => r.itemId),
		session
	);
	const defOf = new Map(defs.map((d) => [String(d._id), d]));
	const values = await giftValues(defs, session);
	for (const row of rows) {
		assertGiftable(
			defOf.get(String(row.itemId)),
			values.get(String(row.itemId)) ?? 0,
			event.minItemValueCents
		);
	}
	const wrapped = await wrapInParcel(
		actor.userId,
		ids,
		parcelRef(parcelId),
		session,
		{ favourite: { $ne: true } }
	);
	if (!wrapped) {
		throw new SantaError(
			409,
			"ITEM_UNAVAILABLE",
			"One of these items is no longer in your inventory."
		);
	}
	// Wrapped items leave the inventory: unequip the last copies.
	await pruneLoadout(actor.userId, {
		itemIds: rows.map((r) => r.itemId),
		session,
	});
	return wrapped.map((copy) => ({
		...copy,
		valueCents: values.get(String(copy.itemId)) ?? 0,
	}));
}

/**
 * Wrap a gift, or replace the one already wrapped (the old items come back
 * in the same transaction). Open until gift submissions close; after the
 * re-link only for givers who got a new recipient, until `finalAt`, and only
 * as a replacement.
 */
export function wrapGift(
	actor: SantaActor,
	input: SantaGiftInput,
	now: Date
): Promise<void> {
	// Ids are hex: lower-case them so "ABC…" and "abc…" are one copy.
	const ids = [...new Set(input.items.map((id) => id.toLowerCase()))];
	if (ids.length < 1 || ids.length > SANTA_GIFT_MAX_ITEMS) {
		throw new SantaError(
			400,
			"GIFT_SIZE",
			`A gift holds 1 to ${SANTA_GIFT_MAX_ITEMS} items.`
		);
	}
	return withTransaction(async (session) => {
		const event = await requireEvent(now, session);
		if (!event.matchedAt) {
			throw new SantaError(409, "GIFT_CLOSED", "Players are not matched yet.");
		}
		const entry = await lockEntry(event, actor, session);
		// The giver only: the recipient was drawn, not chosen, and a giver
		// must never miss the deadline because of the other player's state.
		await assertTransferAllowed({ actor, kind: "gift", now, session });
		const existing = await liveParcel(event, actor, session);
		// Once the cycle is re-linked only a re-matched giver may change a gift.
		const open = event.relinkedAt
			? Boolean(entry.rematchedAt && existing) &&
				now.getTime() < event.finalAt.getTime()
			: now.getTime() < event.giftDeadlineAt.getTime();
		if (!open || existing?.state === "opened") {
			throw new SantaError(
				409,
				"GIFT_CLOSED",
				"Gift submissions are closed. Your gift can no longer be changed."
			);
		}
		if (existing) {
			await returnParcel(existing._id, "replaced", now, session);
		}
		const parcelId = new mongoose.Types.ObjectId();
		const items = await takeItems(event, actor, ids, parcelId, session);
		await SecretSantaParcelModel.create(
			[
				{
					_id: parcelId,
					card: cleanNote(input.card, SANTA_CARD_MAX),
					eventId: event._id,
					items,
					live: true,
					paper: input.paper,
					recipientId: entry.recipientId,
					santaId: actor.userId,
					santaSteamId: actor.steamId,
					state: "wrapped",
				},
			],
			{ session }
		);
	});
}

/** Take the gift back entirely. Only before gift submissions close. */
export function unwrapGift(actor: SantaActor, now: Date): Promise<void> {
	return withTransaction(async (session) => {
		const event = await requireEvent(now, session);
		await lockEntry(event, actor, session);
		if (event.relinkedAt || now.getTime() >= event.giftDeadlineAt.getTime()) {
			throw new SantaError(
				409,
				"GIFT_CLOSED",
				"Gift submissions are closed. A gift can be changed, not taken back."
			);
		}
		const existing = await liveParcel(event, actor, session);
		if (
			!(
				existing &&
				(await returnParcel(existing._id, "unwrapped", now, session))
			)
		) {
			throw new SantaError(404, "NO_GIFT", "You have not wrapped a gift.");
		}
	});
}
