// Items in a casino round: take the stakers' inventory items into the round
// (they leave the inventory while it runs), hand them to the winner, and
// move a hold to the next round (lottery rollover). The inventory package
// does the moves (../inventory/holds); these wrap them in casino errors and
// return the round's item views.
import { ProfileModel } from "@hype/db";
import { InventoryError } from "../inventory/errors";
import {
	awardHeldItems,
	type HeldAwardFound,
	holdItems as holdInventoryItems,
	reholdItems as reholdInventoryItems,
} from "../inventory/holds";
import { heldItemViews, type ItemView } from "./common";
import { CasinoError } from "./errors";
import type { ObjectId, Session } from "./types";

type Id = ObjectId | string;

export interface LockRef {
	refId: ObjectId;
	refType: string;
}

/**
 * Take the given inventory items of `userId` into the round `ref` (inventory
 * package helper, all-or-nothing): they leave the inventory until the round
 * hands them out. Any item that is not theirs any more → 409
 * ITEM_UNAVAILABLE and the surrounding transaction aborts. Returns the held
 * copies (`id`: what the round stores) with their catalog price (cents);
 * never trust client prices.
 */
export async function holdItems(
	userId: Id,
	inventoryItemIds: readonly string[],
	ref: LockRef,
	session: Session
): Promise<ItemView[]> {
	const ids = [...new Set(inventoryItemIds)];
	if (ids.length === 0) {
		throw new CasinoError(400, "NO_ITEMS", "You have not added any items!");
	}
	let held: { id: string }[];
	try {
		held = await holdInventoryItems(userId, ids, ref, session);
	} catch (error) {
		if (error instanceof InventoryError) {
			throw CasinoError.wrap(
				error,
				409,
				"ITEM_UNAVAILABLE",
				"One or more of the selected items is no longer available."
			);
		}
		throw error;
	}
	return heldItemViews(
		held.map((copy) => copy.id),
		session
	);
}

/**
 * Hand every item held by `ref` to the winner's inventory. `found`: a win,
 * so the items others staked reach the winner's found-items inbox;
 * `offFeed`: they stay off the public drops feed (`awardHeldItems`).
 */
export async function awardRoundItems(
	ref: LockRef,
	to: { userId: Id; steamId?: string | null },
	session: Session,
	how: { found?: HeldAwardFound; offFeed?: boolean } = {}
): Promise<number> {
	const moved = await awardHeldItems(
		ref,
		{ steamId: to.steamId ?? "", userId: to.userId },
		session,
		how
	);
	return moved.length;
}

/**
 * A giveaway win: the pot goes to the winner and reaches their found-items
 * inbox as a gift from the host. Silent: the "You won" notification is the
 * one notice. `offFeed`: a guild-only giveaway (#6337).
 */
export async function releaseGiveawayWin(
	ref: LockRef,
	winner: { userId: Id; steamId?: string | null },
	hostId: Id,
	session: Session,
	offFeed = false
): Promise<number> {
	const host = await ProfileModel.findOne(
		{ userId: hostId },
		{ name: 1 },
		{ session }
	).lean<{ name?: string | null }>();
	const from = { name: host?.name || "A player", userId: hostId };
	return await awardRoundItems(ref, winner, session, {
		found: { from, method: "gift", silent: true },
		offFeed,
	});
}

/** Re-point the hold of held items to another holder (lottery rollover). */
export async function reholdItems(
	heldIds: readonly Id[],
	from: LockRef,
	to: LockRef,
	session: Session
): Promise<number> {
	if (heldIds.length === 0) {
		return 0;
	}
	// Through the item gateway: the new hold is written to the item history.
	return await reholdInventoryItems(heldIds, from, to, session);
}
