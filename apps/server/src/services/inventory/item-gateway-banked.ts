// What is left of the players' bank, retired on 3 Dec 2026: rows that lie in
// it, held by nothing, go back to their owners' inventories.
import { BankItemModel, mongoose } from "@hype/db";

import { leaveHold } from "./item-gateway-hold";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;

const oid = (id: string | ObjectId) => new mongoose.Types.ObjectId(String(id));

/** `via` of the entry that moved a banked copy back when the bank was retired. */
export const BANK_RETIRED_VIA = "bank-retired";

/** Ids of rows still lying in the old bank (not held by anything), oldest first. */
export async function bankedRowIds(limit: number): Promise<ObjectId[]> {
	const rows = await BankItemModel.find(
		{ deleted: false, locked: false },
		{ _id: 1 }
	)
		.sort({ _id: 1 })
		.limit(limit)
		.lean<{ _id: ObjectId }[]>();
	return rows.map((row) => row._id);
}

/**
 * Move rows that lie in the old bank (not held by anything) back to their
 * owners' inventories. Returns the count.
 */
export async function returnBanked(
	ids: readonly (string | ObjectId)[],
	session: ClientSession
): Promise<number> {
	const moved = await leaveHold(
		{ _id: { $in: ids.map(oid) }, locked: false },
		null,
		(row) => ({
			event: "unbanked",
			holderId: row.userId,
			via: BANK_RETIRED_VIA,
		}),
		session
	);
	return moved.length;
}
