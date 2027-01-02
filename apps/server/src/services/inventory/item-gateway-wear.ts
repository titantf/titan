// The item gateway for the wear of a kept weapon (#1599). Every function changes
// the row in place (same `_id`, same owner, same serial): wear goes down, only a
// kit puts it up again (#1658), and a weapon that breaks stays in the inventory
// as Broken for good, with its one item history entry in the same transaction.
// A weapon that is out on a game server gets its lease here too (#7016).
// Which reports count is decided by the caller
// (services/game/items/weapon-wear.ts), and what a kit does by
// ./weapon-kit-use.ts, whose spent kit has the history entry of its use.
import {
	BankItemModel,
	InventoryItemModel,
	MarketListingModel,
	mongoose,
} from "@hype/db";

import { NOT_BROKEN } from "./broken";
import type { InventoryRowLean } from "./item-gateway-rows";
import { keepSerial } from "./item-gateway-wrap";
import { type ItemRef, recordItemEvents } from "./item-history";
import { NOT_WRAPPED } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;
type Id = string | ObjectId;

/** Filter part: only a copy that was repaired this often (never repaired has no number). */
export const repairedTimes = (repairs: number) => ({
	"weapon.repairs": repairs > 0 ? repairs : { $in: [null, 0] },
});

/** A copy as it was read: how often it had been repaired then. */
interface ReadCopy {
	_id: Id;
	repairs: number;
}

/**
 * Lower the durability of a kept weapon `userId` owns to `durability`; a copy
 * already at or below it stays (no number yet is full), and so does one that
 * was repaired since it was read. True when it changed.
 */
export async function wearDownCopy(
	copy: ReadCopy,
	userId: Id,
	durability: number,
	session: ClientSession
): Promise<boolean> {
	const field = "weapon.durability";
	const above = [{ [field]: { $gt: durability } }, { [field]: null }];
	const filter = {
		$or: above,
		_id: copy._id,
		userId,
		weapon: { $ne: null },
		...repairedTimes(copy.repairs),
	};
	const res = await InventoryItemModel.updateOne(
		filter as Record<string, unknown>,
		{ $set: { [field]: durability } },
		{ session }
	);
	return res.modifiedCount > 0;
}

/**
 * The kept weapon `rowId` of `userId` is out on a game server until `until`
 * (#7016, ./lent.ts), or back (null). False when it is not theirs, or gone.
 */
export async function lendCopy(
	rowId: Id,
	userId: Id,
	until: Date | null,
	session: ClientSession
): Promise<boolean> {
	const res = await InventoryItemModel.updateOne(
		{ _id: rowId, userId, weapon: { $ne: null } } as Record<string, unknown>,
		until
			? { $set: { "weapon.lentUntil": until } }
			: { $unset: { "weapon.lentUntil": 1 } },
		{ session }
	);
	return res.matchedCount > 0;
}

/** Where the copy of an old inventory row id went (#3130). */
export interface MovedCopy {
	/** Its new row in the owner's own inventory: a listing they took back. */
	inventoryId?: ObjectId;
	/** Its durability now, when it is on the market or a game holds it. */
	waiting?: number;
}

/**
 * A copy that left the inventory as row `oldId` and still belongs to `userId`
 * (#3130). On the market or held by a game its durability goes down to
 * `durability` where it waits, at least 1: a weapon never breaks there. Taken
 * back from the market it has a new row, which the caller writes to. Null when
 * it is another player's by now, or gone: their weapon is never touched.
 */
export async function wearDownMoved(
	oldId: Id,
	userId: Id,
	wear: { durability: number; repairs: number },
	session: ClientSession
): Promise<MovedCopy | null> {
	const rowId = new mongoose.Types.ObjectId(String(oldId));
	const owner = new mongoose.Types.ObjectId(String(userId));
	const left = Math.max(wear.durability, 1);
	const lower = (prefix: string) => ({
		filter: {
			$or: [
				{ [`${prefix}weapon.durability`]: { $gt: left } },
				{ [`${prefix}weapon.durability`]: null },
			],
			[`${prefix}weapon.repairs`]:
				wear.repairs > 0 ? wear.repairs : { $in: [null, 0] },
		} as Record<string, unknown>,
		update: { $set: { [`${prefix}weapon.durability`]: left } },
	});

	const held = await BankItemModel.findOne(
		{ deleted: false, sourceInventoryItemId: rowId, userId: owner },
		{ weapon: 1 },
		{ session }
	).lean<{ _id: ObjectId; weapon?: { durability?: number } | null }>();
	if (held?.weapon) {
		const { filter, update } = lower("");
		const res = await BankItemModel.updateOne(
			{ ...filter, _id: held._id, deleted: false },
			update,
			{ session }
		);
		return {
			waiting: res.modifiedCount > 0 ? left : held.weapon.durability,
		};
	}

	// The seller's listings only; the newest that took this row.
	const listing = await MarketListingModel.findOne(
		{ sellerId: owner, "snapshot.inventoryItemId": String(rowId) },
		{ snapshot: 1, status: 1 },
		{ session, sort: { createdAt: -1 } }
	).lean<{
		_id: ObjectId;
		snapshot?: {
			serial?: number;
			weapon?: { durability?: number } | null;
		} | null;
		status: string;
	}>();
	const listed = listing?.snapshot;
	if (!(listing && listed?.weapon)) {
		return null;
	}
	if (listing.status === "active") {
		const { filter, update } = lower("snapshot.");
		const res = await MarketListingModel.updateOne(
			{ ...filter, _id: listing._id, status: "active" },
			update,
			{ session }
		);
		return {
			waiting: res.modifiedCount > 0 ? left : listed.weapon.durability,
		};
	}
	if (typeof listed.serial !== "number") {
		return null;
	}
	const back = await InventoryItemModel.findOne(
		{ serial: listed.serial, userId: owner },
		{ _id: 1 },
		{ session }
	).lean<{ _id: ObjectId }>();
	return back ? { inventoryId: back._id } : null;
}

/**
 * Set the durability a kit gave a kept weapon `userId` owns, and count the
 * repair, so wear reported from before it changes nothing. The copy keeps the
 * hold of the kit (#483). False when it broke, was wrapped or was repaired
 * since it was read; then nothing was written.
 */
export async function repairCopy(
	copy: ReadCopy,
	userId: Id,
	durability: number,
	session: ClientSession,
	heldUntil?: Date
): Promise<boolean> {
	const filter = {
		_id: copy._id,
		userId,
		weapon: { $ne: null },
		...repairedTimes(copy.repairs),
		...NOT_BROKEN,
		...NOT_WRAPPED,
	};
	const res = await InventoryItemModel.updateOne(
		filter as Record<string, unknown>,
		{
			$inc: { "weapon.repairs": 1 },
			$set: { "weapon.durability": durability },
			...(heldUntil ? { $max: { heldUntil } } : {}),
		},
		{ session }
	);
	return res.modifiedCount > 0;
}

/**
 * Mark a kept weapon `userId` owns as broken, with nothing left of it. `extra`
 * adds conditions the row must still meet (its source, not wrapped). Null when
 * nothing matched or it is broken already; then nothing was written.
 */
export async function breakCopy(
	rowId: Id,
	userId: Id,
	ref: ItemRef,
	session: ClientSession,
	extra: Record<string, unknown> = {}
): Promise<InventoryRowLean | null> {
	const filter = {
		...extra,
		_id: rowId,
		userId,
		weapon: { $ne: null },
		...NOT_BROKEN,
	};
	const before = await InventoryItemModel.findOneAndUpdate(
		filter as Record<string, unknown>,
		{ $set: { "weapon.brokenAt": new Date(), "weapon.durability": 0 } },
		{ returnDocument: "before", session }
	).lean<InventoryRowLean>();
	if (!before) {
		return null;
	}
	const [serial] = await recordItemEvents(
		[
			{
				actorId: userId,
				event: "broken",
				holderId: userId,
				location: "inventory",
				ref,
				row: before,
				rowLocation: "inventory",
				via: "worn-out",
			},
		],
		session
	);
	await keepSerial(before, serial, session);
	return before;
}
