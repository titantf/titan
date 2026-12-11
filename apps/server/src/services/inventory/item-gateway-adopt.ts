// The item gateway for the backfill (see ./item-gateway.ts): give rows that
// predate the item history a serial and their first entry WITHOUT moving
// them. Each function re-reads its rows inside the transaction and only
// touches the ones that still have no serial, so a second run, or a run next
// to live traffic, never numbers a copy twice.
import type { mongoose } from "@hype/db";
import {
	BankItemModel,
	InventoryItemModel,
	MarketListingModel,
} from "@hype/db";

import type { InventoryRowLean } from "./item-gateway";
import type { PastStep } from "./item-history";
import { recordAdoptions } from "./item-history";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;

const NO_SERIAL = { serial: { $exists: false } };

const setSerial = (id: ObjectId, serial: number | undefined) => ({
	updateOne: {
		filter: { _id: id, ...NO_SERIAL },
		update: { $set: { serial } },
	},
});

/**
 * Adopt inventory rows. `stepsFor` may return past sales and trades of a row
 * that were matched with certainty (in time order, ending at its owner).
 */
export async function adoptInventoryRows(
	ids: readonly ObjectId[],
	stepsFor: (row: InventoryRowLean) => readonly PastStep[],
	session: ClientSession
): Promise<number> {
	const rows = await InventoryItemModel.find(
		{ _id: { $in: ids }, ...NO_SERIAL },
		null,
		{ session }
	).lean<InventoryRowLean[]>();
	if (rows.length === 0) {
		return 0;
	}
	const serials = await recordAdoptions(
		rows.map((row) => ({
			row,
			rowLocation: "inventory" as const,
			steps: stepsFor(row),
		})),
		session
	);
	await InventoryItemModel.bulkWrite(
		rows.map((row, i) => setSerial(row._id, serials[i])),
		{ session }
	);
	return rows.length;
}

interface HeldRow {
	_id: ObjectId;
	depositedAt?: Date;
	itemId: ObjectId;
	userId: ObjectId;
}

/** Adopt held rows that are still open ("held since it was taken"). */
export async function adoptHeldRows(
	ids: readonly ObjectId[],
	session: ClientSession
): Promise<number> {
	const rows = await BankItemModel.find(
		{ _id: { $in: ids }, deleted: false, ...NO_SERIAL },
		null,
		{ session }
	).lean<HeldRow[]>();
	if (rows.length === 0) {
		return 0;
	}
	const serials = await recordAdoptions(
		rows.map((row) => ({
			row: {
				_id: row._id,
				createdAt: row.depositedAt ?? null,
				itemId: row.itemId,
				userId: row.userId,
			},
			rowLocation: "bank" as const,
		})),
		session
	);
	await BankItemModel.bulkWrite(
		rows.map((row, i) => setSerial(row._id, serials[i])),
		{ session }
	);
	return rows.length;
}

interface ListingRow {
	_id: ObjectId;
	createdAt?: Date;
	itemId: ObjectId;
	sellerId: ObjectId;
	snapshot?: { quantity?: number } | null;
}

/** Adopt copies that sit in an active market listing (the serial goes into its snapshot). */
export async function adoptListedCopies(
	ids: readonly ObjectId[],
	session: ClientSession
): Promise<number> {
	const rows = await MarketListingModel.find(
		{
			_id: { $in: ids },
			"snapshot.serial": { $exists: false },
			status: "active",
		},
		null,
		{ session }
	).lean<ListingRow[]>();
	if (rows.length === 0) {
		return 0;
	}
	const serials = await recordAdoptions(
		rows.map((row) => ({
			row: {
				_id: row._id,
				createdAt: row.createdAt ?? null,
				itemId: row.itemId,
				quantity: row.snapshot?.quantity ?? 1,
				userId: row.sellerId,
			},
			rowLocation: "market" as const,
		})),
		session
	);
	await MarketListingModel.bulkWrite(
		rows.map((row, i) => ({
			updateOne: {
				filter: { _id: row._id, status: "active" },
				update: { $set: { "snapshot.serial": serials[i] } },
			},
		})),
		{ session }
	);
	return rows.length;
}
