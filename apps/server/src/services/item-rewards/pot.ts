// The pot of an item reward (#1496): the author's own copies, held from the
// moment the contract is published. Each function runs inside the caller's
// transaction, together with the state change that causes it, so a copy is
// held, paid or returned once or not at all:
//   holdPot     author's inventory -> held for `ref`
//   payFromPot  held -> the player who finished
//   returnPot   held -> back into the author's inventory
// Two payouts that reach for the same copy conflict in the database: one
// commits, the other runs again and takes the next copy.
import type { ItemSource } from "@hype/contracts/item-source";
import { BankItemModel, InventoryItemModel, mongoose } from "@hype/db";

import {
	awardHeldItems,
	type HoldRef,
	holdItems,
	releaseHeldItems,
} from "../inventory/holds";
import { ItemRewardError } from "./errors";
import { offerableCounts, rewardCopies, STACK_UNITS_MAX } from "./own";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

export interface PotLine {
	itemId: Id;
	quantity: number;
}

const oid = (id: Id | string) => new mongoose.Types.ObjectId(String(id));

/** The held rows of a pot. */
const potRows = (ref: HoldRef) => ({
	deleted: false,
	locked: true,
	"lockRef.refId": oid(ref.refId),
	"lockRef.refType": ref.refType,
});

const STAYS =
	"Copies stay with you when they are equipped, a favourite, on hold, in an open trade, or have paint, a name or anything else of their own.";

/** The author has too few copies to give. */
export const shortError = (name: string, has: number, needs: number) =>
	new ItemRewardError(
		409,
		"REWARD_ITEMS_SHORT",
		has === 0
			? `You have no ${name} you can give. ${STAYS}`
			: `This needs ${needs} x ${name} and you can give ${has}. ${STAYS}`
	);

/**
 * Take the copies of `lines` out of the author's inventory and hold them for
 * `ref`, all or nothing. Single copies go first; an old stack gives one unit
 * per pass.
 */
export async function holdPot(
	authorId: Id,
	lines: readonly PotLine[],
	names: ReadonlyMap<string, string>,
	ref: HoldRef,
	session: Session
): Promise<number> {
	const counts = await offerableCounts(
		authorId,
		lines.map((line) => line.itemId),
		session
	);
	const missing = new Map<string, number>();
	for (const line of lines) {
		const id = String(line.itemId);
		const has = counts.get(id) ?? 0;
		if (has < line.quantity) {
			throw shortError(names.get(id) ?? "that item", has, line.quantity);
		}
		missing.set(id, line.quantity);
	}
	const copies = await rewardCopies(
		authorId,
		lines.map((line) => line.itemId),
		session
	);
	let held = 0;
	for (let pass = 0; pass < STACK_UNITS_MAX && missing.size > 0; pass += 1) {
		const ids: Id[] = [];
		for (const [itemId, needs] of missing) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction, at most 5 items
			const rows = await InventoryItemModel.find(
				{ ...copies, itemId: oid(itemId) },
				{ _id: 1 },
				{ session }
			)
				.sort({ quantity: 1, _id: 1 })
				.limit(needs)
				.lean();
			ids.push(...rows.map((row) => row._id));
			if (rows.length === needs) {
				missing.delete(itemId);
			} else {
				missing.set(itemId, needs - rows.length);
			}
		}
		if (ids.length === 0) {
			break;
		}
		held += (await holdItems(authorId, ids, ref, session)).length;
	}
	const [left] = missing;
	if (left) {
		throw shortError(names.get(left[0]) ?? "that item", 0, left[1]);
	}
	return held;
}

/**
 * Hand one player the `lines` of a pot. All or nothing: null, and nothing
 * moved, when the pot does not hold enough of each item any more. Returns how
 * many copies the player got. `earned`: what they finished for it (#1963).
 */
export async function payFromPot(
	ref: HoldRef,
	lines: readonly PotLine[],
	winner: { steamId?: string | null; userId: Id },
	session: Session,
	earned?: ItemSource
): Promise<number | null> {
	const ids: Id[] = [];
	for (const line of lines) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, at most 5 items
		const rows = await BankItemModel.find(
			{ ...potRows(ref), itemId: line.itemId },
			{ _id: 1 },
			{ session }
		)
			.sort({ _id: 1 })
			.limit(line.quantity)
			.lean();
		if (rows.length < line.quantity) {
			return null;
		}
		ids.push(...rows.map((row) => row._id));
	}
	if (ids.length === 0) {
		return 0;
	}
	const won = await awardHeldItems(ref, winner, session, {
		event: "won",
		found: { earned, method: "contract" },
		scope: { ids },
	});
	return won.length;
}

/** Give what a pot still holds back to its author. Returns the count. */
export const returnPot = (ref: HoldRef, session: Session): Promise<number> =>
	releaseHeldItems(ref, session);
