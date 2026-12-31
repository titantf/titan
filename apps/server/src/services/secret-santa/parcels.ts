// Parcels: with ./delivery.ts the only code that moves Secret Santa items.
// Putting a gift in is how a player joins: the entry is created with it.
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
import { PRESENT_NAME } from "@hype/contracts/gift-wrap";
import {
	SANTA_CARD_MAX,
	SANTA_GIFT_MAX_ITEMS,
	type SantaGiftInput,
} from "@hype/contracts/secret-santa";
import {
	InventoryItemModel,
	mongoose,
	SecretSantaBanModel,
	SecretSantaEntryModel,
	SecretSantaParcelModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { cleanNote } from "../../lib/sanitize";
import { cleanItemName } from "../commerce/items";
import { pruneLoadout } from "../inventory";
import {
	unwrapFromParcel,
	wrapInParcel,
} from "../inventory/item-gateway-parcel";
import { moveBlockReason } from "../market/tradable";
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
	utcLabel,
} from "./common";
import {
	type GiftDef,
	giftValues,
	isRefundTicket,
	loadGiftDefs,
} from "./gift-rules";
import { requireEvent, stageOf } from "./schedule";

interface InventoryRow {
	_id: ObjectId;
	favourite?: boolean;
	itemId: ObjectId;
	legacyId?: number | string | null;
	paidPrice?: number | null;
	quantity?: number | null;
	wrap?: { by: ObjectId } | null;
}

/** The parcel as the item history names it. */
export const parcelRef = (parcelId: Id) => ({
	id: parcelId,
	type: "SecretSantaParcel",
});

/**
 * Re-create the parcel's rows in `owner`'s inventory (the giver's on a
 * return, the recipient's on delivery), with their original ids, through the
 * item gateway. A private gift (`offFeed`) stays off the drops feed (#1061).
 */
export async function putRows(
	parcel: Pick<ParcelDoc, "_id" | "items" | "offFeed" | "santaId">,
	owner: { steamId: string; userId: Id },
	session: Session
): Promise<void> {
	await unwrapFromParcel(
		parcel.items,
		parcel.santaId,
		owner,
		parcelRef(parcel._id),
		session,
		{ offFeed: Boolean(parcel.offFeed) }
	);
}

/**
 * Give a wrapped parcel back to its giver (unwrap, replace, cancel, nobody
 * to give to, a recipient who may not receive it). False when it was not
 * wrapped any more: nothing moves.
 */
export async function returnParcel(
	parcelId: ObjectId,
	reason: "unwrapped" | "replaced" | "cancelled" | "solo" | "refused",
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

/**
 * One parcel of a sweep, in its own transaction: what `move` answers, or null
 * when it failed. A failed parcel is logged and stays wrapped for the next
 * run, and the sweep goes on with the others.
 */
export async function trySettle(
	parcelId: ObjectId,
	move: (session: Session) => Promise<boolean>
): Promise<boolean | null> {
	try {
		return await withTransaction(move);
	} catch (error) {
		logEvent(
			"warn",
			{ action: "secret_santa.parcel_failed", parcelId: String(parcelId) },
			error
		);
		return null;
	}
}

/** End of the player's active Secret Santa ban (from earlier years), or null. */
export async function santaBanUntil(
	userId: Id,
	now: Date,
	session?: Session | null
): Promise<Date | null> {
	const ban = await SecretSantaBanModel.findOne(
		{ expiresAt: { $gt: now }, liftedAt: null, userId },
		{ expiresAt: 1 },
		session ? { session } : {}
	)
		.sort({ expiresAt: -1 })
		.lean<{ expiresAt: Date }>();
	return ban?.expiresAt ?? null;
}

const liveParcel = (event: EventDoc, actor: SantaActor, session: Session) =>
	SecretSantaParcelModel.findOne(
		{ eventId: event._id, live: true, santaId: actor.userId },
		null,
		{ session }
	).lean<ParcelDoc>();

/**
 * One item of a gift: not a refund ticket, not an item that cannot be given
 * (#530), and worth MORE than the minimum.
 * Gift Shop items (gift cards, Titan+ passes, EXP packs) are gifts (#1350).
 * A present from another player is not named by what is inside (#5330).
 */
function assertGiftable(
	def: GiftDef | undefined,
	valueCents: number,
	minCents: number,
	hidden: boolean
): void {
	const known = def ? cleanItemName(def.name) : "This item";
	const name = hidden ? PRESENT_NAME : known;
	if (!def || isRefundTicket(def)) {
		throw new SantaError(
			400,
			"ITEM_NOT_GIFTABLE",
			`${name} cannot be given: refund tickets are not gifts.`
		);
	}
	const reason = moveBlockReason(def, "gift");
	if (reason) {
		throw new SantaError(400, "ITEM_NOT_GIFTABLE", `${name}: ${reason}`);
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
			event.minItemValueCents,
			Boolean(row.wrap && String(row.wrap.by) !== String(actor.userId))
		);
	}
	const wrapped = await wrapInParcel(
		actor.userId,
		ids,
		parcelRef(parcelId),
		session,
		{ favourite: { $ne: true } },
		"santa"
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
 * Join by putting a gift in, or swap the gift already in (the old items come
 * back in the same transaction). Open while joining is open; a matched gift
 * keeps its recipient. Returns the event id so the caller can run the
 * rolling match once this has committed.
 */
export async function wrapGift(
	actor: SantaActor,
	input: SantaGiftInput,
	now: Date
): Promise<ObjectId> {
	// Ids are hex: lower-case them so "ABC…" and "abc…" are one copy.
	const ids = [...new Set(input.items.map((id) => id.toLowerCase()))];
	if (ids.length < 1 || ids.length > SANTA_GIFT_MAX_ITEMS) {
		throw new SantaError(
			400,
			"GIFT_SIZE",
			`A gift holds 1 to ${SANTA_GIFT_MAX_ITEMS} items.`
		);
	}
	return await withTransaction(async (session) => {
		const event = await requireEvent(now, session);
		if (stageOf(event, now) !== "join") {
			throw new SantaError(
				409,
				"GIFT_CLOSED",
				stageOf(event, now) === "upcoming"
					? "Secret Santa has not opened yet."
					: "Joining is closed. Gifts can no longer be put in or changed."
			);
		}
		const until = await santaBanUntil(actor.userId, now, session);
		if (until) {
			throw new SantaError(
				403,
				"SANTA_BANNED",
				`You cannot take part in Secret Santa until ${utcLabel(until)}.`
			);
		}
		await assertTransferAllowed({ actor, kind: "gift", now, session });
		// Bumping the entry conflicts with a match or a take-back in flight.
		const entry = await SecretSantaEntryModel.findOneAndUpdate(
			{ eventId: event._id, userId: actor.userId },
			{
				$inc: { rev: 1 },
				$setOnInsert: { state: "waiting", steamId: actor.steamId },
			},
			{ returnDocument: "after", session, upsert: true }
		).lean<EntryDoc>();
		if (!entry || entry.state === "returned") {
			throw new SantaError(
				409,
				"GIFT_CLOSED",
				"Joining is closed. Gifts can no longer be put in or changed."
			);
		}
		const existing = await liveParcel(event, actor, session);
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
					...(input.offFeed ? { offFeed: true } : {}),
					paper: input.paper,
					recipientId: entry.recipientId ?? null,
					santaId: actor.userId,
					santaSteamId: actor.steamId,
					state: "wrapped",
				},
			],
			{ session }
		);
		return event._id;
	});
}

/** Take the gift back and leave. Only while it has no recipient yet. */
export function unwrapGift(actor: SantaActor, now: Date): Promise<void> {
	return withTransaction(async (session) => {
		const event = await requireEvent(now, session);
		if (stageOf(event, now) !== "join") {
			throw new SantaError(
				409,
				"GIFT_CLOSED",
				"Joining is closed. Gifts can no longer be taken back."
			);
		}
		const entry = await SecretSantaEntryModel.findOneAndUpdate(
			{ eventId: event._id, userId: actor.userId },
			{ $inc: { rev: 1 } },
			{ returnDocument: "after", session }
		).lean<EntryDoc>();
		if (entry && entry.state !== "waiting") {
			throw new SantaError(
				409,
				"GIFT_MATCHED",
				"Your gift already has a recipient. You can swap the items until joining closes, but not take it back."
			);
		}
		const existing = await liveParcel(event, actor, session);
		if (
			!(
				existing &&
				(await returnParcel(existing._id, "unwrapped", now, session))
			)
		) {
			throw new SantaError(404, "NO_GIFT", "You have not put a gift in.");
		}
		if (entry) {
			await SecretSantaEntryModel.deleteOne({ _id: entry._id }, { session });
		}
	});
}
