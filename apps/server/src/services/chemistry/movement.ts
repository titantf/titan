// The only two places Chemistry Sets move items: copies poured into a set are
// used up here, and every item a set flow gives (a dropped, bought or
// granted set, a crafted copy) is granted here. Both go through the item
// gateway, which writes the ownership log.
import { InventoryItemModel } from "@hype/db";

import { endCopies } from "../inventory/item-gateway";
import type { ItemCause } from "../inventory/item-history";
import {
	type ClientSession,
	grantItems,
	type Id,
	type Owner,
} from "../inventory/items";
import { pruneLoadout } from "../inventory/loadout";
import { NOT_WRAPPED } from "../inventory/wrapped";
import {
	gemHoldUntil,
	type HoldCopy,
	type MadeFrom,
	madeFrom,
} from "../market/item-hold";
import { ChemistryError } from "./errors";

/** Why an item was granted (for the ownership log). */
export type ChemistryMovement =
	| "chemistry.craft"
	| "chemistry.drop"
	| "chemistry.purchase"
	| "chemistry.grant";

/**
 * Use up exactly `rowIds` of `owner` (all of them or none: a row that moved
 * meanwhile aborts the caller's transaction) and unequip definitions whose
 * last copy went. `run` is the set they go into: without it the history reads
 * like a trading card set that was crafted (medals/progress.ts, #6584). Returns
 * the hold of what is made from them (#483).
 */
export async function destroyRows(
	owner: Owner,
	itemId: Id,
	rowIds: Id[],
	run: Id,
	session: ClientSession
): Promise<MadeFrom> {
	if (rowIds.length === 0) {
		return {};
	}
	const rows = await InventoryItemModel.find(
		{ _id: { $in: rowIds }, userId: owner.userId },
		{ heldUntil: 1, noResale: 1 },
		{ session }
	).lean<HoldCopy[]>();
	const removed = await endCopies(
		owner.userId,
		rowIds,
		{
			event: "used",
			ref: { id: run, type: "ChemistrySetProgress" },
			via: "craft",
		},
		session,
		{ itemId, ...NOT_WRAPPED }
	);
	if (removed.length !== rowIds.length) {
		throw new ChemistryError(
			409,
			"CHEMISTRY_COPIES_CHANGED",
			"Some of these copies just left your inventory. Nothing was added; try again."
		);
	}
	await pruneLoadout(owner.userId, { itemIds: [itemId], session });
	return madeFrom(rows);
}

/** Item history origin of each granting movement. */
const GRANT_ORIGIN: Record<ChemistryMovement, ItemCause["origin"]> = {
	"chemistry.craft": "craft",
	"chemistry.drop": "drop",
	"chemistry.grant": "staff",
	"chemistry.purchase": "shop",
};

interface GrantOneOptions {
	/** The staff member of a `chemistry.grant`. */
	actorId?: Id;
	/** The hold of what the copy is made from (#483). */
	heldUntil?: Date;
	/** One of them is from a repeat set crate (#2038). */
	noResale?: boolean;
}

/** Give `owner` one copy of `itemId`; returns the new inventory row id. */
export async function grantOne(
	owner: Owner,
	itemId: Id,
	reason: ChemistryMovement,
	session: ClientSession,
	{ actorId, heldUntil: held, noResale }: GrantOneOptions = {}
): Promise<string> {
	const heldUntil =
		reason === "chemistry.purchase"
			? await gemHoldUntil(owner.userId, new Date(), session)
			: held;
	const [inventoryId] = await grantItems(owner, itemId, 1, session, {
		cause: {
			activity: "chemistry",
			...(actorId ? { actorId } : {}),
			origin: GRANT_ORIGIN[reason],
		},
		heldUntil,
		noResale,
	});
	return String(inventoryId);
}
