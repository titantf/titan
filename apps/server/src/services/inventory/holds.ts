// Holds: how the casino, coinflip and market packages take a player's
// inventory items into a game, a giveaway, the lottery or a mystery box and
// hand them out again. A held copy is in nobody's inventory, so it cannot be
// traded, listed, equipped or used while the game runs. The rows are written
// by the item gateway (./item-gateway-hold.ts), which records every step in
// the item history.
//
// This replaces the players' bank (retired 3 Dec 2026): games take items from
// the inventory, and winnings and returns go straight to an inventory.

import { InventoryItemModel, type mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { InventoryError } from "./errors";
import { type FoundBatch, recordFound } from "./found";
import { bankedRowIds, returnBanked } from "./item-gateway-banked";
import {
	awardHeld,
	type HeldCopy,
	type HoldRef,
	type HoldScope,
	holdFromInventory,
	reholdItems as reholdInGateway,
	returnHeld,
} from "./item-gateway-hold";
import { pruneLoadout } from "./loadout";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;
type Id = string | ObjectId;

export type { HoldRef, HoldScope } from "./item-gateway-hold";

/** A copy a game holds: `id` is what the game stores (not an inventory row). */
export interface HeldItem {
	id: string;
	itemId: ObjectId;
}

const gone = () =>
	new InventoryError(
		409,
		"ITEM_UNAVAILABLE",
		"One or more of the selected items are no longer available."
	);

const favourite = () =>
	new InventoryError(
		409,
		"FAVOURITE",
		"Favourited items cannot be put into a game. Unfavourite them first."
	);

/**
 * Take the inventory items `inventoryIds` of `userId` into a game (coinflip,
 * jackpot, giveaway, lottery, mystery box). All or nothing; pass the caller's
 * session. Returns the held copies in the order of the (distinct) ids. An
 * item that leaves the inventory is unequipped when it was the last copy.
 * A favourite is refused (`FAVOURITE`), like a sale or a listing of one.
 */
export async function holdItems(
	userId: Id,
	inventoryIds: readonly Id[],
	ref: HoldRef,
	session: ClientSession
): Promise<HeldItem[]> {
	const ids = [...new Set(inventoryIds.map(String))];
	const held: HeldCopy[] | null = await holdFromInventory(
		userId,
		ids,
		ref,
		session
	);
	if (!held) {
		const protectedRow = await InventoryItemModel.exists({
			_id: { $in: ids },
			favourite: true,
			userId,
		}).session(session);
		throw protectedRow ? favourite() : gone();
	}
	await pruneLoadout(userId, {
		itemIds: held.map((copy) => copy.itemId),
		session,
	});
	return held.map((copy) => ({ id: String(copy._id), itemId: copy.itemId }));
}

/**
 * Give every item held by `ref` back to its owner's inventory (a cancelled
 * game, a withdrawn box). Returns the count.
 */
export function releaseHeldItems(
	ref: HoldRef,
	session?: ClientSession,
	scope?: HoldScope
): Promise<number> {
	return withTransaction((tx) => returnHeld(ref, tx, scope), { session });
}

/** Re-point the hold of held items to another holder (lottery rollover). Returns the count. */
export function reholdItems(
	heldIds: readonly Id[],
	from: HoldRef,
	to: HoldRef,
	session: ClientSession
): Promise<number> {
	return reholdInGateway(heldIds, from, to, session);
}

/** How a won pot reaches the winner's found-items inbox (see `awardHeldItems`). */
export type HeldAwardFound = Omit<FoundBatch, "recipients">;

/** What an award was: a win (default) or a sale (a mystery box). */
export interface HeldAward {
	event?: "won" | "sold";
	/**
	 * The items that were someone else's are written to the winner's
	 * found-items inbox in the same transaction (their own stake is not found).
	 */
	found?: HeldAwardFound;
	/** Keeps the prize of a guild-only giveaway off the public drops feed (#6337). */
	offFeed?: boolean;
	/** Only some of the held rows (a mystery box names its rows and seller). */
	scope?: HoldScope;
	/** `via` of the history entry instead of the hold's own. */
	via?: string;
}

/**
 * Hand every item held by `ref` to the winner's inventory. Returns the new
 * inventory row ids. `how` says what it was (`HeldAward`).
 */
export async function awardHeldItems(
	ref: HoldRef,
	winner: { steamId?: string | null; userId: Id },
	session: ClientSession,
	how: HeldAward = {}
): Promise<string[]> {
	const copies = await awardHeld(ref, winner, session, {
		event: how.event ?? "won",
		offFeed: how.offFeed,
		scope: how.scope,
		via: how.via,
	});
	const won = copies.filter(
		(copy) => String(copy.fromUserId) !== String(winner.userId)
	);
	if (how.found && won.length > 0 && winner.steamId) {
		await recordFound(
			{
				...how.found,
				recipients: [
					{
						refs: won.map((copy) => ({
							id: String(copy.inventoryId),
							itemId: copy.itemId,
							kind: "item" as const,
						})),
						steamId: winner.steamId,
						userId: winner.userId,
					},
				],
			},
			session
		);
	}
	return copies.map((copy) => String(copy.inventoryId));
}

/* ------------------------------ the old bank ------------------------------ */

/** Rows one transaction of `returnBankedItems` moves. */
export const BANK_RETURN_BATCH = 200;

/**
 * Move items that still lie in the old bank (held by nothing) back to their
 * owners' inventories, `BANK_RETURN_BATCH` rows per transaction, at most
 * `max` rows per call. Safe to repeat: a moved row is closed, so a second run
 * finds nothing. Returns how many items moved.
 */
export async function returnBankedItems(max = 5000): Promise<number> {
	let moved = 0;
	while (moved < max) {
		// biome-ignore lint/performance/noAwaitInLoops: one batch at a time, each reads what the last one left
		const ids = await bankedRowIds(Math.min(BANK_RETURN_BATCH, max - moved));
		if (ids.length === 0) {
			break;
		}
		const count = await withTransaction((session) =>
			returnBanked(ids, session)
		);
		if (count === 0) {
			// A racing run took this batch; the next read starts after it.
			break;
		}
		moved += count;
	}
	return moved;
}
