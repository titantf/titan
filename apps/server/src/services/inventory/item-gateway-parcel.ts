// The item gateway for copies held in a gift parcel (Secret Santa), like
// ./item-gateway.ts: every function writes the ItemHistory entries in the
// same transaction, and no other file may write the rows (the ratchet test).
//
//   wrapInParcel      giver's rows leave the inventory for the parcel   locked
//   unwrapFromParcel  the rows come back with their `_id`: to the giver
//                     (unlocked) or to the recipient (traded)
//
// The parcel keeps every per-copy field (ITEM_COPY_FIELDS: the serial, the
// item level, the shop price paid…), so a copy comes out as it went in.
import type { mongoose } from "@hype/db";
import { InventoryItemModel, ITEM_COPY_FIELDS } from "@hype/db";
import type { InventoryRowLean } from "./item-gateway";
import { pickCopyData } from "./item-gateway";
import type { ItemRef } from "./item-history";
import { recordItemEvents } from "./item-history";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;
type Id = string | ObjectId;

/** A copy as a parcel holds it: the row's `_id` and its per-copy fields. */
export interface WrappedCopy {
	inventoryItemId: ObjectId;
	itemId: ObjectId;
	legacyId?: number | string | null;
	level?: number | null;
	paidPrice?: number | null;
	quantity?: number | null;
	serial?: number | null;
}

const PARCEL_SUFFIX = /Parcel$/u;

/** `secretsanta` from `SecretSantaParcel`… */
const viaOf = (ref: ItemRef): string =>
	ref.type.replace(PARCEL_SUFFIX, "").toLowerCase();

/**
 * Take the giver's rows `ids` out of the inventory into the parcel `ref`
 * (all or nothing: rows matching `extra` too, e.g. not favourited). Null when
 * one of them is not theirs any more (the caller aborts the transaction).
 * Returns the copies in the order of `ids`.
 */
export async function wrapInParcel(
	userId: Id,
	ids: readonly Id[],
	ref: ItemRef,
	session: ClientSession,
	extra: Record<string, unknown> = {}
): Promise<WrappedCopy[] | null> {
	const filter = { ...extra, _id: { $in: ids }, userId };
	const rows = await InventoryItemModel.find(filter, null, {
		session,
	}).lean<InventoryRowLean[]>();
	if (rows.length !== ids.length) {
		return null;
	}
	const removed = await InventoryItemModel.deleteMany(filter, { session });
	if (removed.deletedCount !== ids.length) {
		return null;
	}
	const byId = new Map(rows.map((row) => [String(row._id), row]));
	const ordered = ids.map((id) => byId.get(String(id)) as InventoryRowLean);
	const serials = await recordItemEvents(
		ordered.map((row) => ({
			event: "locked" as const,
			holderId: row.userId,
			location: "inventory" as const,
			ref,
			row,
			rowLocation: "inventory" as const,
			via: viaOf(ref),
		})),
		session
	);
	return ordered.map((row, i) => ({
		...(pickCopyData(row, ITEM_COPY_FIELDS) as Partial<WrappedCopy>),
		inventoryItemId: row._id,
		itemId: row.itemId,
		quantity: row.quantity ?? 1,
		serial: serials[i] ?? null,
	}));
}

/**
 * Re-create the parcel's copies in `to`'s inventory with their original
 * `_id`: back to the giver (`unlocked`) or delivered to the recipient
 * (`traded`). The caller has already moved the parcel out of `wrapped` (its
 * guard), so this runs once per parcel.
 */
export async function unwrapFromParcel(
	copies: readonly WrappedCopy[],
	giverId: Id,
	to: { steamId?: string | null; userId: Id },
	ref: ItemRef,
	session: ClientSession
): Promise<void> {
	if (copies.length === 0) {
		return;
	}
	const back = String(to.userId) === String(giverId);
	const serials = await recordItemEvents(
		copies.map((copy) => ({
			event: back ? ("unlocked" as const) : ("traded" as const),
			...(back ? {} : { fromUserId: giverId, toUserId: to.userId }),
			holderId: to.userId,
			location: "inventory" as const,
			ref,
			row: {
				_id: copy.inventoryItemId,
				itemId: copy.itemId,
				quantity: copy.quantity ?? 1,
				serial: copy.serial ?? null,
				userId: giverId,
			},
			rowLocation: "inventory" as const,
			via: viaOf(ref),
		})),
		session
	);
	await InventoryItemModel.insertMany(
		copies.map((copy, i) => ({
			...pickCopyData(copy, ITEM_COPY_FIELDS),
			_id: copy.inventoryItemId,
			favourite: false,
			itemId: copy.itemId,
			loadoutSlot: null,
			quantity: copy.quantity ?? 1,
			serial: serials[i],
			steamId: to.steamId ?? undefined,
			userId: to.userId,
		})),
		{ session }
	);
}
