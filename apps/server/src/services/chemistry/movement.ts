// The only two places Chemistry Sets move items: copies poured into a set are
// used up here, and every item a set flow gives (a dropped, bought or
// granted set, a crafted copy) is granted here. Both go through the item
// gateway, which writes the ownership log.
import { endCopies } from "../inventory/item-gateway";
import type { ItemCause } from "../inventory/item-history";
import type { ClientSession, Id, Owner } from "../inventory/items";
import { grantItems } from "../inventory/items";
import { pruneLoadout } from "../inventory/loadout";
import { ChemistryError } from "./errors";

/** Why an item was destroyed or granted (for the ownership log). */
export type ChemistryMovement =
	| "chemistry.add"
	| "chemistry.craft"
	| "chemistry.drop"
	| "chemistry.purchase"
	| "chemistry.grant"
	| "chemistry.start";

/**
 * Use up exactly `rowIds` of `owner` (all of them or none: a row that moved
 * meanwhile aborts the caller's transaction) and unequip definitions whose
 * last copy went.
 */
export async function destroyRows(
	owner: Owner,
	itemId: Id,
	rowIds: Id[],
	_reason: ChemistryMovement,
	session: ClientSession
): Promise<void> {
	if (rowIds.length === 0) {
		return;
	}
	const removed = await endCopies(
		owner.userId,
		rowIds,
		{ event: "used", via: "craft" },
		session,
		{ itemId }
	);
	if (removed.length !== rowIds.length) {
		throw new ChemistryError(
			409,
			"CHEMISTRY_COPIES_CHANGED",
			"Some of these copies just left your inventory. Nothing was added; try again."
		);
	}
	await pruneLoadout(owner.userId, { itemIds: [itemId], session });
}

/** Item history origin of each granting movement. */
const GRANT_ORIGIN: Record<
	Exclude<ChemistryMovement, "chemistry.add" | "chemistry.start">,
	ItemCause["origin"]
> = {
	"chemistry.craft": "craft",
	"chemistry.drop": "drop",
	"chemistry.grant": "staff",
	"chemistry.purchase": "shop",
};

/** Give `owner` one copy of `itemId`; returns the new inventory row id. */
export async function grantOne(
	owner: Owner,
	itemId: Id,
	reason: keyof typeof GRANT_ORIGIN,
	session: ClientSession,
	/** The staff member of a `chemistry.grant`. */
	actorId?: Id
): Promise<string> {
	const [inventoryId] = await grantItems(owner, itemId, 1, session, {
		cause: {
			activity: "chemistry",
			...(actorId ? { actorId } : {}),
			origin: GRANT_ORIGIN[reason],
		},
	});
	return String(inventoryId);
}
