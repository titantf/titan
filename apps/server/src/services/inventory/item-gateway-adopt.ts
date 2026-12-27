// The item gateway for the backfill (see ./item-gateway.ts): give rows that
// predate the item history a serial and their first entry WITHOUT moving
// them. Each function re-reads its rows inside the transaction and only
// touches the ones that still have no serial, so a second run, or a run next
// to live traffic, never numbers a copy twice.
import {
	BankItemModel,
	InventoryItemModel,
	MarketListingModel,
	type mongoose,
} from "@hype/db";
import type { KeptWeaponRobot } from "@hype/game-contract";

import type { InventoryRowLean } from "./item-gateway";
import { type PastStep, recordAdoptions } from "./item-history";
import type { TitanWeapon } from "./titan-weapons";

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

/**
 * Put `rarity` on the kept weapons of one definition that have none yet
 * (#1656), held and in the bank. No owner change, create or delete, so no
 * history entry.
 */
export async function rateKeptCopies(
	itemId: ObjectId,
	rarity: string
): Promise<void> {
	const rate = {
		updateMany: {
			filter: {
				itemId,
				"weapon.classType": { $exists: true },
				"weapon.rarity": { $exists: false },
			},
			update: { $set: { "weapon.rarity": rarity } },
		},
	};
	await Promise.all([
		InventoryItemModel.bulkWrite([rate]),
		BankItemModel.bulkWrite([rate]),
	]);
}

/**
 * Give the copies of one definition that have no weapon yet `weapon` (#1650),
 * held and in the bank: how many. The row, its serial and its owner stay, so
 * no history entry.
 */
export async function armCopies(
	itemId: ObjectId,
	weapon: TitanWeapon
): Promise<number> {
	const arm = {
		updateMany: {
			filter: { itemId, "weapon.classType": { $exists: false } },
			// Not an edit by the player: `updatedAt` stays.
			timestamps: false,
			update: { $set: { weapon } },
		},
	};
	const [held, banked] = await Promise.all([
		InventoryItemModel.bulkWrite([arm]),
		BankItemModel.bulkWrite([arm]),
	]);
	return held.modifiedCount + banked.modifiedCount;
}

/**
 * The way back from `armCopies`, for the rows `ids` only: how many had the
 * weapon. Takes it off only with `write`.
 */
export async function disarmCopies(
	itemId: ObjectId,
	ids: readonly ObjectId[],
	write: boolean
): Promise<number> {
	const filter = {
		_id: { $in: [...ids] },
		itemId,
		"weapon.source": "titan" as const,
	};
	if (!write) {
		const counts = await Promise.all([
			InventoryItemModel.countDocuments(filter),
			BankItemModel.countDocuments(filter),
		]);
		return counts[0] + counts[1];
	}
	const disarm = {
		updateMany: {
			filter,
			timestamps: false,
			update: { $unset: { weapon: 1 as const } },
		},
	};
	const [held, banked] = await Promise.all([
		InventoryItemModel.bulkWrite([disarm]),
		BankItemModel.bulkWrite([disarm]),
	]);
	return held.modifiedCount + banked.modifiedCount;
}

/**
 * Give copies with a kept weapon their robot (#2929), held and in the bank: how
 * many had none. The row, its serial and its owner stay, so no history entry.
 */
export async function giveCopyRobots(
	copies: readonly { id: ObjectId; robot: KeptWeaponRobot }[]
): Promise<number> {
	const give = copies.map(({ id, robot }) => ({
		updateOne: {
			filter: {
				_id: id,
				"weapon.classType": { $exists: true },
				"weapon.robot": { $exists: false },
			},
			// Not an edit by the player: `updatedAt` stays.
			timestamps: false,
			update: { $set: { "weapon.robot": robot } },
		},
	}));
	const [held, banked] = await Promise.all([
		InventoryItemModel.bulkWrite(give),
		BankItemModel.bulkWrite(give),
	]);
	return held.modifiedCount + banked.modifiedCount;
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
