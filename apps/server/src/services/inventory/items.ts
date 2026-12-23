// Core item mutations: grant, sell, delete, favourite, plus the ownership
// helpers the other item modules (use, chests, collection, titanium) share.
// Every multi-document change runs in `withTransaction`; item consumption is a
// conditional delete on { _id, userId } so a double click can only win once.
// Rows are created and removed through the item gateway (./item-gateway.ts),
// which writes the item history in the same transaction.
import type { SellResult } from "@hype/contracts/inventory";
import { isKeepsakeItemType } from "@hype/contracts/item-schema";
import {
	InventoryItemModel,
	type mongoose,
	type StoreItem,
	StoreItemModel,
} from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import { isSellable, sellPrice, toItemDefView } from "./catalog";
import { InventoryError, itemNotFound } from "./errors";
import { createCopies, endCopy } from "./item-gateway";
import type { ItemCause, ItemEnd } from "./item-history";
import { pruneLoadout } from "./loadout";
import { assertNotWrapped, NOT_WRAPPED, refuseIfWrapped } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;
export type ClientSession = mongoose.ClientSession;
export type Id = string | ObjectId;
export type StoreItemDoc = StoreItem & { _id: ObjectId };

export interface Owner {
	steamId: string;
	userId: Id;
}

/* --------------------------------- helpers -------------------------------- */

/** Load an owned inventory row together with its item definition. */
export async function loadOwned(
	owner: Owner,
	inventoryId: Id,
	session?: ClientSession
) {
	const row = await InventoryItemModel.findOne(
		{ _id: inventoryId, userId: owner.userId },
		null,
		{ session }
	).lean();
	if (!row) {
		throw itemNotFound();
	}
	const item = await StoreItemModel.findById(row.itemId, null, {
		session,
	}).lean<StoreItemDoc>();
	if (!item) {
		throw itemNotFound();
	}
	return { item, row };
}

/**
 * Atomically remove an owned row for good (fails for the loser of a race).
 * `end` says how it ended; the item gateway writes it to the item history.
 * A wrapped present (#1351) is never consumed: ITEM_WRAPPED.
 */
export async function consume(
	owner: Owner,
	inventoryId: Id,
	session: ClientSession,
	end: ItemEnd,
	extra: Record<string, unknown> = {}
) {
	const removed = await endCopy(
		{ _id: inventoryId, userId: owner.userId, ...NOT_WRAPPED, ...extra },
		end,
		session
	);
	if (!removed) {
		await refuseIfWrapped(
			{ _id: inventoryId, userId: owner.userId },
			"used up",
			session
		);
		throw new InventoryError(
			409,
			"ITEM_GONE",
			"This item is no longer in your inventory."
		);
	}
	return removed;
}

/**
 * The items `pickRandomItem` can draw for `candidates`: items staff retired
 * (`retiredAt`) never drop. Chest contents (#125) list this same filter.
 */
export const dropCandidates = (candidates: Record<string, unknown>) => ({
	...candidates,
	retiredAt: null,
});

/**
 * Uniformly random StoreItem matching `filter` (legacy ORDER BY RAND() LIMIT 1, crypto RNG).
 * Items staff retired (`retiredAt`) never drop: chests, crafted crates, fragments.
 */
export async function pickRandomItem(
	candidates: Record<string, unknown>,
	session?: ClientSession
): Promise<StoreItemDoc | null> {
	const filter = dropCandidates(candidates);
	const total = await StoreItemModel.countDocuments(filter, { session });
	if (total === 0) {
		return null;
	}
	return StoreItemModel.findOne(filter, null, { session })
		.sort({ _id: 1 })
		.skip(randomInt(0, total))
		.lean<StoreItemDoc>();
}

export interface GrantOptions {
	/** Why the copies exist: written to the item history (and the drops feed). */
	cause: ItemCause;
	/** Credits (cents) paid per unit in the shop; caps the 60% buy-back. */
	paidPrice?: number;
	/** The effect id of an Unusual title (#1449), on every copy of the grant. */
	unusual?: number;
}

const validPaidPrice = (paidPrice: number | undefined) =>
	typeof paidPrice === "number" && Number.isFinite(paidPrice) && paidPrice >= 0
		? Math.round(paidPrice)
		: undefined;

/**
 * Give `quantity` copies (one row each, like legacy) of an item definition.
 * Exported for other packages (shop purchases, rewards, payouts). Every copy
 * gets a serial, its own level (rolled by the gateway from the definition's
 * range, never from a caller value) and its first history entry in the same
 * transaction: the caller's `session`, the ambient one, or a new one.
 */
export function grantItems(
	owner: Owner,
	itemId: Id,
	quantity: number,
	session: ClientSession | undefined,
	{ cause, paidPrice, unusual }: GrantOptions
): Promise<ObjectId[]> {
	if (!Number.isSafeInteger(quantity) || quantity < 1) {
		return Promise.reject(
			new InventoryError(400, "INVALID_QUANTITY", "Invalid quantity")
		);
	}
	return withTransaction(
		async (tx) => {
			const [ids] = await createCopies(
				[
					{
						itemId,
						owner,
						paidPrice: validPaidPrice(paidPrice),
						quantity,
						unusual,
					},
				],
				cause,
				tx
			);
			return ids ?? [];
		},
		{ session }
	);
}

/**
 * One copy of `itemId` for each of many players in one write (a community
 * reward): the same history and feed rows as `grantItems`, without a round
 * trip per player. Returns the new row id of each owner, in `owners` order.
 */
export async function grantItemToMany(
	owners: readonly Owner[],
	itemId: Id,
	session: ClientSession,
	cause: ItemCause
): Promise<ObjectId[]> {
	const ids = await createCopies(
		owners.map((owner) => ({ itemId, owner, quantity: 1 })),
		cause,
		session
	);
	return ids.map((rows) => {
		const [id] = rows;
		if (!id) {
			throw new Error("grantItemToMany: a grant created no row");
		}
		return id;
	});
}

/** Consume one owned row and unequip its definition when it was the last copy. */
export async function consumeAndRelease(
	owner: Owner,
	inventoryId: Id,
	itemId: Id,
	session: ClientSession,
	end: ItemEnd,
	extra: Record<string, unknown> = {}
) {
	const removed = await consume(owner, inventoryId, session, end, extra);
	await pruneLoadout(owner.userId, { itemIds: [itemId], session });
	return removed;
}

/* ---------------------------------- sell ---------------------------------- */

/**
 * sell_item.php: 60% of the current shop price (capped by the price paid),
 * never for favourites/unsellables.
 */
export function sellItem(owner: Owner, inventoryId: Id): Promise<SellResult> {
	return withTransaction(async (session) => {
		const { item, row } = await loadOwned(owner, inventoryId, session);
		if (row.favourite) {
			throw new InventoryError(
				400,
				"FAVOURITE",
				"Favourited items cannot be sold. Unfavourite it first."
			);
		}
		assertNotWrapped(row, "sold");
		if (!isSellable(item)) {
			throw new InventoryError(
				400,
				"NOT_SELLABLE",
				"This item cannot be sold back to the shop."
			);
		}
		const payout = sellPrice(item, row.paidPrice);
		await consumeAndRelease(
			owner,
			inventoryId,
			item._id,
			session,
			{ event: "destroyed", via: "shop-sell" },
			{ favourite: false }
		);
		const balance = await credit(owner.userId, "credits", payout, {
			meta: { itemId: String(item._id) },
			reason: "inventory.sell",
			ref: { id: String(row._id), type: "InventoryItem" },
			session,
		});
		return { balance, item: toItemDefView(item), payout };
	});
}

/* --------------------------------- delete --------------------------------- */

/**
 * delete_item.php: permanently trash an unfavourited item. A badge, a medal
 * or a bounty head is never deleted, favourited or not (#1469): NOT_DELETABLE.
 */
export function deleteItem(
	owner: Owner,
	inventoryId: Id
): Promise<{ item: SellResult["item"] }> {
	return withTransaction(async (session) => {
		const { item, row } = await loadOwned(owner, inventoryId, session);
		if (isKeepsakeItemType(item.type)) {
			throw new InventoryError(
				400,
				"NOT_DELETABLE",
				"Badges, medals and bounty heads can't be deleted."
			);
		}
		if (row.favourite) {
			throw new InventoryError(
				400,
				"FAVOURITE",
				"Favourited items cannot be deleted. Unfavourite it first."
			);
		}
		assertNotWrapped(row, "deleted");
		await consumeAndRelease(
			owner,
			inventoryId,
			item._id,
			session,
			{ event: "destroyed", via: "deleted" },
			{ favourite: false }
		);
		return { item: toItemDefView(item) };
	});
}

/* -------------------------------- favourite ------------------------------- */

/** favourite_item.php (single row). */
export async function setFavourite(
	owner: Owner,
	inventoryId: Id,
	favourite: boolean
): Promise<{ favourite: boolean }> {
	const res = await InventoryItemModel.updateOne(
		{ _id: inventoryId, userId: owner.userId },
		{ $set: { favourite } }
	);
	if (res.matchedCount === 0) {
		throw itemNotFound();
	}
	return { favourite };
}

/** Speed-favourite mode: toggle every copy of an item definition. */
export async function setFavouriteForItem(
	owner: Owner,
	itemId: Id,
	favourite: boolean
): Promise<{ favourite: boolean; updated: number }> {
	const res = await InventoryItemModel.updateMany(
		{ itemId, userId: owner.userId },
		{ $set: { favourite } }
	);
	if (res.matchedCount === 0) {
		throw itemNotFound();
	}
	return { favourite, updated: res.modifiedCount };
}
