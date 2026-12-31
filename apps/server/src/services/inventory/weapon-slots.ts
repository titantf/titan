// The picks of custom weapons had the loadout slot ids 100 to 126, which round
// music (100), the mini hats (101 to 106) and the mention sound (107) have too:
// one preset holds one row per slot id, so putting one on took the other off
// (#5878). Weapons have ids of their own now (@hype/contracts/weapon-loadout),
// and this moves the picks players have. Run by the job `weapon-slots`; safe to
// run again.
import {
	WEAPON_SLOT_BASE,
	WEAPON_SLOT_ID_MAX,
	weaponOfSlotId,
} from "@hype/contracts/weapon-loadout";
import { LoadoutSlotModel, mongoose, StoreItemModel } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

const OLD_BASE = 100;
const STEP = WEAPON_SLOT_BASE - OLD_BASE;
const OLD_SLOTS = { $gte: OLD_BASE, $lte: WEAPON_SLOT_ID_MAX - STEP };
const BATCH = 500;

/** `data_migrations` marker: every weapon pick has its own slot id. */
export const WEAPON_SLOTS_MIGRATION_ID = "weapon-slots-5878";

export interface WeaponSlotsReport {
	/** Old picks that went: the player picked a weapon there again since. */
	dropped: number;
	moved: number;
}

interface PickRow {
	itemId?: ObjectId | null;
	slot: number;
}

const isOld = ({ slot }: PickRow) =>
	slot >= OLD_SLOTS.$gte && slot <= OLD_SLOTS.$lte;

/** Which of these rows are a weapon under an old slot id: the item tells. */
async function oldPicks<Row extends PickRow>(
	rows: readonly Row[],
	session?: mongoose.ClientSession
): Promise<Set<Row>> {
	const old = rows.filter((row) => row.itemId && isOld(row));
	if (old.length === 0) {
		return new Set();
	}
	const weapons = await StoreItemModel.distinct(
		"_id",
		{ _id: { $in: old.map(({ itemId }) => itemId) }, type: "Custom Weapon" },
		{ session }
	);
	const ids = new Set(weapons.map(String));
	return new Set(old.filter(({ itemId }) => ids.has(String(itemId))));
}

/** The rows with every weapon under its own slot id, for picks kept elsewhere. */
export async function inWeaponSlots<Row extends PickRow>(
	rows: readonly Row[],
	session?: mongoose.ClientSession
): Promise<Row[]> {
	const old = await oldPicks(rows, session);
	return rows.map((row) =>
		old.has(row) ? { ...row, slot: row.slot + STEP } : row
	);
}

/** The class and weapon slot of a pick that may still have its old slot id. */
export const weaponPlaceOf = (slot: number) =>
	weaponOfSlotId(slot) ?? weaponOfSlotId(slot + STEP);

/** The rows that can be a weapon pick, moved or not; the copy tells. */
export const WEAPON_ROWS = { $gte: OLD_BASE, $lte: WEAPON_SLOT_ID_MAX };

/**
 * Moves every weapon pick with an old slot id to the weapon's own: of all
 * players, or of one before a pick of theirs changes.
 */
export async function moveWeaponPicks(
	owner?: ObjectId | string,
	session?: mongoose.ClientSession
): Promise<WeaponSlotsReport> {
	const rows = await LoadoutSlotModel.find(
		{
			...(owner ? { userId: owner } : {}),
			itemId: { $ne: null },
			slot: OLD_SLOTS,
		},
		{ itemId: 1, preset: 1, slot: 1, userId: 1 },
		{ session }
	).lean();
	const old = [...(await oldPicks(rows, session))];
	const report = { dropped: 0, moved: 0 };
	for (let at = 0; at < old.length; at += BATCH) {
		const batch = old.slice(at, at + BATCH);
		// biome-ignore-start lint/performance/noAwaitInLoops: one batch after the other
		const taken = await LoadoutSlotModel.find(
			{
				$or: batch.map(({ preset, slot, userId }) => ({
					preset,
					slot: slot + STEP,
					userId,
				})),
			},
			{ _id: 0, preset: 1, slot: 1, userId: 1 },
			{ session }
		).lean();
		const place = (row: { preset: number; userId: ObjectId }, slot: number) =>
			`${row.userId}:${row.preset}:${slot}`;
		const full = new Set(taken.map((row) => place(row, row.slot)));
		const result = await LoadoutSlotModel.bulkWrite(
			batch.map((row) => {
				const { _id, itemId, slot } = row;
				const filter = { _id, itemId, slot };
				return full.has(place(row, slot + STEP))
					? { deleteOne: { filter } }
					: {
							updateOne: {
								filter,
								timestamps: false,
								update: { $set: { slot: slot + STEP } },
							},
						};
			}),
			{ ordered: false, session }
		);
		// biome-ignore-end lint/performance/noAwaitInLoops: one batch after the other
		report.dropped += result.deletedCount;
		report.moved += result.modifiedCount;
	}
	return report;
}

const markers = () =>
	mongoose.connection.collection<{ _id: string; at: Date }>("data_migrations");

/**
 * Runs until it finds nothing left to move, then never again (null). The first
 * run is while a server of the old version may still save a pick, so a run that
 * moved something is not the last one.
 */
export async function moveWeaponPicksOnce(): Promise<WeaponSlotsReport | null> {
	const _id = WEAPON_SLOTS_MIGRATION_ID;
	if (await markers().findOne({ _id })) {
		return null;
	}
	const report = await moveWeaponPicks();
	if (report.moved + report.dropped === 0) {
		await markers().updateOne(
			{ _id },
			{ $setOnInsert: { at: new Date() } },
			{ upsert: true }
		);
	}
	return report;
}
