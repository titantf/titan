// slot_item.php: put an owned item into the collection book (+XP by rarity)
// and take it out again (#1821).
import { isBountyHeadType } from "@hype/contracts/bounty-head-item";
import type { SlotResult, TakeOutResult } from "@hype/contracts/inventory";
import { isMedalItemType } from "@hype/contracts/medal-items";
import { isPetType } from "@hype/contracts/pets";
import { CollectionSlotModel, mongoose, StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { grantProfileXp } from "../core/grant-xp";
import { recordXpDay } from "../core/xp-day";
import { staysWithOwner } from "../medals/locked";
import { addSeasonXp } from "../progression/seasons/xp";
import { shareThings } from "../social/moment-events-site";

import { assertNotBroken } from "./broken";
import { toItemDefView } from "./catalog";
import { storeCatalog } from "./catalog-cache";
import { COLLECTION_REWARDS } from "./collection-data";
import { slottingPaid } from "./collection-paid";
import { COLLECTION_SECTIONS, sectionMembers } from "./collection-sections";
import { InventoryError, itemNotFound } from "./errors";
import { holdForBook, returnFromBook } from "./item-gateway-book";
import { type Id, loadOwned, type Owner, type StoreItemDoc } from "./items";
import { refuseIfLent } from "./lent";
import { pruneLoadout } from "./loadout";
import { oid } from "./owned-counts";
import { isManagedTitle } from "./staff-items/title-guard";
import { assertNotWrapped } from "./wrapped";

/** The sections this item was the last one of are news for the feed (#1739). */
async function shareFullSections(
	owner: Owner,
	itemId: string,
	session: mongoose.ClientSession
): Promise<void> {
	const members = sectionMembers(await storeCatalog());
	const holding = COLLECTION_SECTIONS.flatMap(({ key, title }, i) => {
		const ids = (members[i] ?? []).map((item) => item.itemId);
		return ids.includes(itemId) ? [{ ids, key, title }] : [];
	});
	if (holding.length === 0) {
		return;
	}
	const slotted = new Set(
		(
			await CollectionSlotModel.distinct("itemId", {
				userId: owner.userId,
			}).session(session)
		).map(String)
	);
	for (const { ids, key, title } of holding) {
		if (ids.every((id) => slotted.has(id))) {
			// biome-ignore lint/performance/noAwaitInLoops: a transaction runs one operation at a time
			await shareThings(
				"collection_done",
				owner.userId,
				[{ id: key, itemId, name: title }],
				{ session }
			);
		}
	}
}

/** Refuses what has no place in the collection book. */
function assertCollectable(item: StoreItemDoc): void {
	if (isManagedTitle(item)) {
		throw new InventoryError(
			409,
			"TITLE_NOT_COLLECTABLE",
			"You hold this title for a role, a rank or a result, so it can't go in the collection book."
		);
	}
	if (isMedalItemType(item.type)) {
		throw new InventoryError(
			409,
			"MEDAL_NOT_COLLECTABLE",
			"Medals stay in your medal collection, so they can't go in the collection book."
		);
	}
	if (isBountyHeadType(item.type)) {
		throw new InventoryError(
			409,
			"HEAD_NOT_COLLECTABLE",
			"Bounty heads stay on your trophy shelf, so they can't go in the collection book."
		);
	}
	if (isPetType(item.type)) {
		throw new InventoryError(
			409,
			"PET_NOT_COLLECTABLE",
			"Pets can't go in the collection book."
		);
	}
	if (staysWithOwner(item)) {
		throw new InventoryError(
			409,
			"LOOK_NOT_COLLECTABLE",
			"You earned this look, so it stays yours and can't go in the collection book."
		);
	}
}

/**
 * slot_item.php: put a copy into the collection book. The entry points to the
 * copy, which is out of reach until it is taken out (#1821). XP by rarity,
 * once per item and copy (./collection-paid.ts). A title the site hands out is
 * refused (#1427): its holder can lose it again. So is a medal (#1478) or a
 * look the player earned (#438): those have a place of their own. With a
 * `session` it is part of the caller's transaction (an Auto slot, #1772).
 */
export function slotIntoCollection(
	owner: Owner,
	inventoryId: Id,
	{ session: outer }: { session?: mongoose.ClientSession } = {}
): Promise<SlotResult> {
	return withTransaction(
		async (session) => {
			const { item, row } = await loadOwned(owner, inventoryId, session);
			assertCollectable(item);
			const already = await CollectionSlotModel.exists({
				itemId: item._id,
				userId: owner.userId,
			}).session(session);
			if (already) {
				throw new InventoryError(
					409,
					"ALREADY_COLLECTED",
					"This item is already in your collection book."
				);
			}
			assertNotWrapped(row, "put in the collection book");
			assertNotBroken(row, "put in the collection book");
			await refuseIfLent(row._id, session);
			// Read before the move writes its own entry.
			const paid = await slottingPaid(owner.userId, [row], session);
			const slotId = new mongoose.Types.ObjectId();
			const copy = await holdForBook(
				owner.userId,
				inventoryId,
				slotId,
				session
			);
			if (!copy) {
				throw new InventoryError(
					409,
					"ITEM_GONE",
					"This item is no longer in your inventory."
				);
			}
			await pruneLoadout(owner.userId, { itemIds: [item._id], session });
			await CollectionSlotModel.create(
				[
					{
						_id: slotId,
						heldItemId: copy.heldItemId,
						itemId: item._id,
						serial: copy.serial,
						steamId: owner.steamId,
						userId: owner.userId,
					},
				],
				{ session }
			);
			await shareFullSections(owner, String(item._id), session);
			const reward = paid(row)
				? 0
				: (COLLECTION_REWARDS[item.quality ?? ""] ?? 0);
			let xp = reward;
			if (reward > 0) {
				const added = await grantProfileXp(
					oid(owner.userId),
					reward,
					{
						meta: { itemId: String(item._id), serial: copy.serial },
						reason: "inventory.collection",
						ref: { id: String(inventoryId), type: "InventoryItem" },
					},
					session
				);
				xp = added ?? reward;
				await recordXpDay(owner.steamId, xp, "other", session);
				await addSeasonXp({
					now: new Date(),
					session,
					steamId: owner.steamId,
					userId: owner.userId,
					xp: reward,
				});
			}
			return { item: toItemDefView(item), reward: xp };
		},
		{ session: outer }
	);
}

/**
 * Take the copy of the book entry `slotId` out again: the same copy, with all
 * that was on it, goes back to the owner's inventory and the place is empty
 * (#1821). XP and section rewards stay. An old entry has no copy to give.
 */
export function takeOutOfCollection(
	owner: Owner,
	slotId: Id,
	{ session: outer }: { session?: mongoose.ClientSession } = {}
): Promise<TakeOutResult> {
	return withTransaction(
		async (session) => {
			const mine = { _id: slotId, userId: owner.userId };
			const slot = await CollectionSlotModel.findOne(mine, null, {
				session,
			}).lean();
			if (!slot) {
				throw new InventoryError(
					404,
					"NOT_IN_BOOK",
					"This item is not in your collection book any more."
				);
			}
			const copy = slot.heldItemId
				? await returnFromBook(slot._id, session)
				: null;
			if (!copy) {
				throw new InventoryError(
					409,
					"NO_COPY_KEPT",
					"This item was slotted when that still used the copy up, so there is no copy to take out."
				);
			}
			const removed = await CollectionSlotModel.deleteOne(mine, { session });
			if (removed.deletedCount !== 1) {
				throw new Error("collection: an entry changed while it was taken out");
			}
			const item = await StoreItemModel.findById(slot.itemId, null, {
				session,
			}).lean<StoreItemDoc>();
			if (!item) {
				throw itemNotFound();
			}
			return { id: String(copy.inventoryId), item: toItemDefView(item) };
		},
		{ session: outer }
	);
}
