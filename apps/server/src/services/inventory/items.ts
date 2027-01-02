// Core item mutations: grant, sell, delete, favourite, plus the ownership
// helpers the other item modules (use, chests, collection, titanium) share.
// Every multi-document change runs in `withTransaction`; item consumption is a
// conditional delete on { _id, userId } so a double click can only win once.
// Rows are created and removed through the item gateway (./item-gateway.ts),
// which writes the item history in the same transaction.
import type { SellResult } from "@hype/contracts/inventory";
import type { SellItemRequest } from "@hype/contracts/inventory-schemas";
import type { ItemPaint } from "@hype/contracts/item-paint";
import { isKeepsakeItem } from "@hype/contracts/item-schema";
import type { PetCopy } from "@hype/contracts/pets";
import { shopAmountText } from "@hype/contracts/shop-currency";
import {
	InventoryItemModel,
	type mongoose,
	type StoreItem,
	StoreItemModel,
} from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import { ambientSession, withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";
import type { KeptWeapon } from "@hype/game-contract";

import { queuePerKey } from "../../lib/queue-per-key";
import { assertNotBroken, refuseIfBroken } from "./broken";
import { sellPrice, toItemDefView } from "./catalog";
import { InventoryError, itemNotFound } from "./errors";
import { createCopies } from "./item-gateway";
import { endUnit } from "./item-gateway-unit";
import type { ItemCause, ItemEnd } from "./item-history";
import { notDeletableMessage } from "./keepsakes";
import { notLent, refuseIfLent } from "./lent";
import { pruneLoadout } from "./loadout";
import { poolIds } from "./pool-ids";
import { sameStack } from "./unusual-stacks";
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
 * Atomically remove an owned copy for good (fails for the loser of a race). An
 * old stack loses one unit and keeps the rest (#5051).
 * `end` says how it ended; the item gateway writes it to the item history.
 * A wrapped present (#1351) is never consumed: ITEM_WRAPPED. Nor is a broken
 * weapon (#1599): ITEM_BROKEN. Nor one that is out on a server (#7016):
 * ITEM_LENT.
 */
export async function consume(
	owner: Owner,
	inventoryId: Id,
	session: ClientSession,
	end: ItemEnd,
	extra: Record<string, unknown> = {}
) {
	const removed = await endUnit(
		{
			_id: inventoryId,
			userId: owner.userId,
			...NOT_WRAPPED,
			...notLent(),
			...extra,
		},
		end,
		session
	);
	if (!removed) {
		const copy = { _id: inventoryId, userId: owner.userId };
		await refuseIfWrapped(copy, "used up", session);
		await refuseIfBroken(copy, "used up", session);
		await refuseIfLent(inventoryId, session);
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
	const ids = await poolIds(filter, session);
	if (ids.length === 0) {
		return null;
	}
	return StoreItemModel.findById(ids[randomInt(0, ids.length)], null, {
		session,
	}).lean<StoreItemDoc>();
}

export interface GrantOptions {
	/** Why the copies exist: written to the item history (and the drops feed). */
	cause: ItemCause;
	/** Bought with real money or new gems, or made from such a copy: the end of its hold (#483). */
	heldUntil?: Date;
	/** From a repeat set crate: the shop does not buy it (#2038). */
	noResale?: boolean;
	/** Credits (cents) paid per unit in the shop; caps the 60% buy-back. */
	paidPrice?: number;
	/** The paint every copy of the grant comes with (#309), found only. */
	paint?: ItemPaint;
	/** The pet the copy is (#1608): one pet is one copy, so only with quantity 1. */
	pet?: PetCopy;
	/** The effect id of an Unusual title (#1449), on every copy of the grant. */
	unusual?: number;
	/** The custom weapon the copy is, saved with it (#1348, #1838). */
	weapon?: KeptWeapon;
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
	{
		cause,
		heldUntil,
		noResale,
		paidPrice,
		paint,
		pet,
		unusual,
		weapon,
	}: GrantOptions
): Promise<ObjectId[]> {
	if (
		!Number.isSafeInteger(quantity) ||
		quantity < 1 ||
		(pet && quantity > 1)
	) {
		return Promise.reject(
			new InventoryError(400, "INVALID_QUANTITY", "Invalid quantity")
		);
	}
	return withTransaction(
		async (tx) => {
			const [ids] = await createCopies(
				[
					{
						heldUntil,
						itemId,
						noResale,
						owner,
						paidPrice: validPaidPrice(paidPrice),
						paint,
						pet,
						quantity,
						unusual,
						weapon,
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

/** Consume one owned copy and unequip its definition when it was the last one. */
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

const inQueue = queuePerKey();

/**
 * One player's sells and deletes, one after another (#3590). They change the
 * same rows, so at once they only push each other out ("Write conflict").
 * Inside a transaction of the caller there is nothing to wait for.
 */
const inOwnersTurn = <T>(owner: Owner, run: () => Promise<T>): Promise<T> =>
	ambientSession() ? run() : inQueue(String(owner.userId), run);

/**
 * sell_item.php: 60% of the current shop price (capped by the price paid),
 * never for favourites/unsellables. Never for less than `expectedPayout`, the
 * amount the seller was shown: PRICE_CHANGED (#3885).
 */
export const sellItem = (
	owner: Owner,
	inventoryId: Id,
	shown: SellItemRequest = {}
): Promise<SellResult> =>
	inOwnersTurn(owner, () => sellNow(owner, inventoryId, shown));

function sellNow(
	owner: Owner,
	inventoryId: Id,
	{ expectedPayout = 0 }: SellItemRequest
): Promise<SellResult> {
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
		assertNotBroken(row, "sold");
		await refuseIfLent(inventoryId, session);
		// A copy that was free (a voucher can pay all of it, #202) returns nothing.
		const payout = sellPrice(item, row.paidPrice);
		if (payout <= 0) {
			throw new InventoryError(
				400,
				"NOT_SELLABLE",
				"This item cannot be sold back to the shop."
			);
		}
		if (payout < expectedPayout) {
			throw new InventoryError(
				409,
				"PRICE_CHANGED",
				`The shop now pays ${shopAmountText("credits", payout)} for this item. Nothing was sold.`
			);
		}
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
 * delete_item.php: permanently trash an unfavourited item. A badge, a medal,
 * a bounty head (#1469), a pet (#1608) or an awarded title (#2019) is never
 * deleted, favourited or not: NOT_DELETABLE.
 */
export const deleteItem = (
	owner: Owner,
	inventoryId: Id
): Promise<{ item: SellResult["item"] }> =>
	inOwnersTurn(owner, () => deleteNow(owner, inventoryId));

function deleteNow(
	owner: Owner,
	inventoryId: Id
): Promise<{ item: SellResult["item"] }> {
	return withTransaction(async (session) => {
		const { item, row } = await loadOwned(owner, inventoryId, session);
		if (isKeepsakeItem(item)) {
			throw new InventoryError(400, "NOT_DELETABLE", notDeletableMessage(item));
		}
		if (row.favourite) {
			throw new InventoryError(
				400,
				"FAVOURITE",
				"Favourited items cannot be deleted. Unfavourite it first."
			);
		}
		assertNotWrapped(row, "deleted");
		assertNotBroken(row, "deleted");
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

/** The heart on the owner's copies that match `only`; says how many match. */
export async function setFavouriteForCopies(
	owner: Owner,
	only: Record<string, unknown>,
	favourite: boolean
): Promise<number> {
	const { matchedCount } = await InventoryItemModel.updateMany(
		{ ...only, userId: owner.userId },
		{ $set: { favourite } }
	);
	return matchedCount;
}

function favouritePresents(owner: Owner, wrapped?: boolean) {
	if (wrapped === undefined) {
		return { "wrap.by": { $in: [null, owner.userId] } };
	}
	return wrapped ? { "wrap.by": owner.userId } : NOT_WRAPPED;
}

/**
 * Speed-favourite mode: toggle every copy of an item definition, or only its
 * stack with `effect` (null: the plain copies, #1724), Shiny or not (#313).
 * `wrapped` picks the presents the owner wrapped, or the other copies (#4270).
 * A present from somebody else is never among them: one that changed with the
 * rest would tell what is inside.
 */
export async function setFavouriteForItem(
	owner: Owner,
	itemId: Id,
	favourite: boolean,
	effect?: number | null,
	shiny?: boolean,
	wrapped?: boolean
): Promise<{ favourite: boolean; updated: number }> {
	const res = await InventoryItemModel.updateMany(
		{
			...(effect === undefined ? {} : sameStack(effect, shiny)),
			...favouritePresents(owner, wrapped),
			itemId,
			userId: owner.userId,
		},
		{ $set: { favourite } }
	);
	if (res.matchedCount === 0) {
		throw itemNotFound();
	}
	return { favourite, updated: res.modifiedCount };
}
