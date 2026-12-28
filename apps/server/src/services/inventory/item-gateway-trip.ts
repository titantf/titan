// Pets that are out on an expedition (#3612) or in a stadium (#3613) wait in the
// bank, held by their trip or by the stadium: nobody can wear, trade, sell,
// breed or release them, and they come home as the same copies.
import {
	BANK_COPY_FIELDS,
	BankItemModel,
	InventoryItemModel,
	type mongoose,
} from "@hype/db";

import { isBroken, NOT_BROKEN } from "./broken";
import { type InventoryRowLean, pickCopyData } from "./item-gateway";
import {
	type HoldRef,
	holdFilter,
	leaveHold,
	type ReleasedCopy,
} from "./item-gateway-hold";
import { recordItemEvents } from "./item-history";
import { isWrapped, NOT_WRAPPED } from "./wrapped";

type Id = mongoose.Types.ObjectId;

export const TRIP_REF = "PetExpedition";
export const STADIUM_REF = "PetStadium";

/** Where a pet is; its history names it by this too. */
type Away = "expedition" | "stadium";

const REF_TYPES: Readonly<Record<Away, string>> = {
	expedition: TRIP_REF,
	stadium: STADIUM_REF,
};

const holdOf = (away: Away, refId: Id): HoldRef => ({
	refId,
	refType: REF_TYPES[away],
});

/** Move one copy out of the bag to where it goes; false when it cannot go. */
export async function holdPet(
	away: Away,
	userId: Id,
	inventoryId: Id,
	refId: Id,
	session: mongoose.ClientSession
): Promise<boolean> {
	const row = await InventoryItemModel.findOne(
		{ _id: inventoryId, userId },
		null,
		{ session }
	).lean<InventoryRowLean & { wrap?: unknown }>();
	if (!row || (row.quantity ?? 1) !== 1 || isBroken(row) || isWrapped(row)) {
		return false;
	}
	const { deletedCount } = await InventoryItemModel.deleteOne(
		{
			_id: row._id,
			userId: row.userId,
			...NOT_BROKEN,
			...NOT_WRAPPED,
			quantity: { $not: { $gte: 2 } },
		},
		{ session }
	);
	if (deletedCount !== 1) {
		return false;
	}
	const [serial] = await recordItemEvents(
		[
			{
				event: "banked",
				holderId: row.userId,
				location: "bank",
				ref: { id: refId, type: REF_TYPES[away] },
				row,
				rowLocation: "inventory",
				via: away,
			},
		],
		session
	);
	if (serial === undefined) {
		throw new Error("A pet that left has no history");
	}
	await BankItemModel.insertMany(
		[
			{
				depositedAt: new Date(),
				itemId: row.itemId,
				...pickCopyData(row, BANK_COPY_FIELDS),
				...(row.favourite ? { favourite: true } : {}),
				...(row.heldUntil ? { heldUntil: row.heldUntil } : {}),
				locked: true,
				lockRef: holdOf(away, refId),
				serial,
				sourceInventoryItemId: row._id,
				sourceInventoryLegacyId:
					typeof row.legacyId === "number" ? row.legacyId : undefined,
				steamId: row.steamId ?? undefined,
				userId: row.userId,
			},
		],
		{ session }
	);
	return true;
}

/** Bring its copies home to their owners' bags: all of them, or one player's. */
export async function returnHome(
	away: Away,
	refId: Id,
	session: mongoose.ClientSession,
	userId?: Id
): Promise<ReleasedCopy[]> {
	return await leaveHold(
		{ ...holdFilter(holdOf(away, refId)), ...(userId ? { userId } : {}) },
		null,
		(row) => ({
			event: "unbanked",
			holderId: row.userId,
			ref: { id: refId, type: REF_TYPES[away] },
			via: away,
		}),
		session
	);
}
