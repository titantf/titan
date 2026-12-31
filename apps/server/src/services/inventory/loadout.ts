// Loadout writes: equip_item.php, random_item.php, unequip_item.php,
// unequip_all.php and the active preset (loadout.php POST loadout_preset). The
// reads are in ./loadout-read.ts. A `layer` is a preset, or one class of it
// (@hype/contracts/loadout-presets, #2024).

import {
	LAYER_MAX,
	layersOf,
	PRESET_ID_MAX,
} from "@hype/contracts/loadout-presets";
import { isMiniHatSlot, MINI_HAT_SLOT_IDS } from "@hype/contracts/mini-hats";
import { otherNameTagSlot } from "@hype/contracts/name-tags";
import { PET_SLOT_ID } from "@hype/contracts/pets";
import { TITLE_SLOT_ID } from "@hype/contracts/player-titles";
import { isWornMedal, WORN_MEDAL_SLOT_ID } from "@hype/contracts/worn-medals";
import {
	InventoryItemModel,
	LoadoutPresetsModel,
	LoadoutSlotModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { type TxOptions, withTransaction } from "@hype/db/lib/tx";

import { takeOffLostLook } from "../flair/lost-look";
import { forgetEquippedTitle } from "../titles/equipped";
import { takeOffLostWardrobe } from "../wardrobe/equip";
import {
	canRandomizeSlot,
	itemFitsSlot,
	LOADOUT_SLOT_BY_ID,
	type LoadoutSlotDef,
	toItemDefView,
} from "./catalog";
import { assertNotCollectable } from "./collectables";
import { InventoryError, itemNotFound } from "./errors";
import { inventoryCopies, withCopy } from "./item-copies";
import { assertEquippableEffect } from "./item-text";
import type { Owner } from "./items";
import {
	assertRealPet,
	EXACT_COPY_SLOT_IDS,
	isExactCopySlot,
	takeOffLostCopies,
} from "./pets/pet-slot";
import { takeOffLostPetTitles } from "./pets/title-slot";
import { assertOwnPreset, invalidPreset } from "./presets/list";
import { NOT_WRAPPED, refuseIfWrapped } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;
type Id = string | ObjectId;

/**
 * Unequip item definitions the user no longer owns a copy of (sold, deleted,
 * consumed, deposited, listed, traded or refunded). Call it inside the same
 * transaction as the removal. With `itemIds` only those definitions are
 * checked; without, every equipped slot of the user is re-validated.
 * Returns the number of slots cleared. A look worn on the website whose last
 * copy left comes off as well (../flair/lost-look.ts, ../wardrobe/equip.ts),
 * and so does every pet and hat whose own copy left (./pets/pet-slot.ts). A pet title
 * comes off a pet that left (./pets/title-slot.ts).
 */
export async function pruneLoadout(
	userId: Id,
	{ itemIds, session }: { itemIds?: Id[]; session?: ClientSession } = {}
): Promise<number> {
	await takeOffLostLook(userId, session);
	await takeOffLostWardrobe(userId, session);
	const exact = await takeOffLostCopies(userId, session);
	await takeOffLostPetTitles(userId, session);
	const candidates = itemIds
		? [...new Set(itemIds.map(String))]
		: (
				await LoadoutSlotModel.distinct(
					"itemId",
					{ itemId: { $ne: null }, userId },
					{ session }
				)
			).map(String);
	if (candidates.length === 0) {
		return exact;
	}
	const owned = new Set(
		// A wrapped present (#1351) does not keep its definition worn.
		(
			await InventoryItemModel.distinct(
				"itemId",
				{ itemId: { $in: candidates }, userId, ...NOT_WRAPPED },
				{ session }
			)
		).map(String)
	);
	const gone = candidates.filter((id) => !owned.has(id));
	if (gone.length === 0) {
		return exact;
	}
	const wornTitle = await LoadoutSlotModel.exists({
		itemId: { $in: gone },
		slot: TITLE_SLOT_ID,
		userId,
	}).session(session ?? null);
	const res = await LoadoutSlotModel.deleteMany(
		{ itemId: { $in: gone }, userId },
		{ session }
	);
	if (wornTitle) {
		forgetEquippedTitle(userId);
	}
	return exact + res.deletedCount;
}

const isUpTo = (max: number, n: number) =>
	Number.isInteger(n) && n >= 0 && n <= max;

/** The slot, of a layer that can exist; whether it does: `assertOwnPreset`. */
export function assertSlot(layer: number, slot: number): LoadoutSlotDef {
	if (!isUpTo(LAYER_MAX, layer)) {
		throw invalidPreset();
	}
	const def = LOADOUT_SLOT_BY_ID.get(slot);
	if (!def) {
		throw new InventoryError(400, "INVALID_SLOT", "Invalid loadout slot.");
	}
	return def;
}

/** Put a copy in a slot (it keeps which copy, #1621), or "random" (null). */
async function upsertSlot(
	owner: Owner,
	preset: number,
	slot: number,
	copy: { _id: ObjectId; itemId: ObjectId } | null,
	session?: ClientSession
) {
	await LoadoutSlotModel.updateOne(
		{ preset, slot, userId: owner.userId },
		{
			$set: {
				itemId: copy?.itemId ?? null,
				steamId: owner.steamId,
				...(copy ? { inventoryId: copy._id } : {}),
			},
			$setOnInsert: { preset, slot, userId: owner.userId },
			...(copy ? {} : { $unset: { inventoryId: 1 } }),
		},
		// No `session` key at all without one: an explicit `session: undefined`
		// would opt out of an ambient transaction (game events, @hype/db tx).
		session ? { session, upsert: true } : { upsert: true }
	);
}

/**
 * Point the slot the user's copies of `itemId` remember (the default slot of
 * their next equip) from `from` to `to`, for a release that moves an item to
 * another slot. Only the slot changes: never the owner or the row.
 */
export async function moveRememberedSlot(
	userId: Id,
	itemId: Id,
	slots: { from: number; to: number },
	session: ClientSession
): Promise<void> {
	await InventoryItemModel.updateMany(
		{ itemId, loadoutSlot: slots.from, userId },
		{ $set: { loadoutSlot: slots.to } },
		{ session }
	);
}

/**
 * Equip an owned item (by InventoryItem id); stores the item definition like
 * legacy, and the copy. Runs in a transaction that also writes the inventory
 * row, so it conflicts with a concurrent sell/delete/deposit of that row instead of
 * equipping an item that is being removed. With a session already in a
 * transaction it joins that one, so it sees a copy granted there.
 */
export function equipItem(
	owner: Owner,
	inventoryId: Id,
	preset: number,
	slot: number,
	options?: TxOptions
) {
	return withTransaction(async (session) => {
		const def = assertSlot(preset, slot);
		await assertOwnPreset(owner.userId, preset, session);
		// A wrapped present (#1351) is never worn: ITEM_WRAPPED.
		const row = await InventoryItemModel.findOneAndUpdate(
			{ _id: inventoryId, userId: owner.userId, ...NOT_WRAPPED },
			// A pet or a mini hat remembers no slot: a remembered slot stays when
			// it is taken off and keeps a copy out of every gift.
			{ $set: { loadoutSlot: isExactCopySlot(slot) ? null : slot } },
			{ returnDocument: "after", session }
		).lean();
		if (!row) {
			await refuseIfWrapped(
				{ _id: inventoryId, userId: owner.userId },
				"equipped",
				session
			);
			throw itemNotFound();
		}
		const item = await StoreItemModel.findById(row.itemId, null, {
			session,
		}).lean();
		if (!item) {
			throw itemNotFound();
		}
		if (!itemFitsSlot(item, def)) {
			throw new InventoryError(
				400,
				"WRONG_SLOT",
				`This item cannot be equipped in the ${def.label} slot.`
			);
		}
		if (slot === PET_SLOT_ID) {
			assertRealPet(row);
		}
		assertEquippableEffect(item);
		if (slot === WORN_MEDAL_SLOT_ID && !isWornMedal(item.function)) {
			throw new InventoryError(
				400,
				"WRONG_SLOT",
				"Only a level medal can be worn in game."
			);
		}
		// A collectable tier is worn as a cosmetic but never used (#821).
		if (def.category === "Consumable") {
			assertNotCollectable(item, "equip");
		}
		const movedFrom = await moveFromPartnerSlot(
			owner,
			preset,
			slot,
			row,
			session
		);
		await upsertSlot(owner, preset, slot, row, session);
		if (slot === TITLE_SLOT_ID) {
			forgetEquippedTitle(owner.userId);
		}
		const favourite = await InventoryItemModel.exists({
			favourite: true,
			itemId: item._id,
			userId: owner.userId,
		}).session(session);
		const copies = await inventoryCopies([row._id], owner.userId, session);
		return {
			...def,
			favourite: Boolean(favourite),
			item: withCopy(toItemDefView(item), copies.get(String(row._id))),
			/** The other name tag or hat slot this was taken out of, or null. */
			movedFrom,
			poolSize: null,
			random: false,
			rolled: null,
		};
	}, options);
}

/**
 * One name tag is never worn in both name tag slots, and one mini hat copy
 * (#1998) never in two of the six hat slots: equipping it into one takes it out
 * of the other (same preset), in the same transaction. Returns the slot it was
 * taken from, or null.
 */
async function moveFromPartnerSlot(
	owner: Owner,
	preset: number,
	slot: number,
	copy: { _id: ObjectId; itemId: ObjectId },
	session: ClientSession
): Promise<number | null> {
	const inPreset = { preset, userId: owner.userId };
	if (isMiniHatSlot(slot)) {
		const others = MINI_HAT_SLOT_IDS.filter((one) => one !== slot);
		const taken = await LoadoutSlotModel.findOneAndDelete(
			{ ...inPreset, inventoryId: copy._id, slot: { $in: others } },
			{ session }
		).lean();
		return taken?.slot ?? null;
	}
	const other = otherNameTagSlot(slot);
	if (other === null) {
		return null;
	}
	const res = await LoadoutSlotModel.deleteOne(
		{ ...inPreset, itemId: copy.itemId, slot: other },
		{ session }
	);
	return res.deletedCount > 0 ? other : null;
}

/**
 * "Random Item" (item_id 0): a favourite of the slot category, rolled by the
 * game items domain (services/game/items/rolls.ts) right away and on every connect.
 * Never the title slot: a title is only shown when the player picks it (#945).
 */
export async function randomizeSlot(
	owner: Owner,
	preset: number,
	slot: number,
	session?: ClientSession
) {
	const def = assertSlot(preset, slot);
	if (!canRandomizeSlot(slot)) {
		throw new InventoryError(
			400,
			"NOT_RANDOM",
			`The ${def.label} slot cannot be random.`
		);
	}
	await assertOwnPreset(owner.userId, preset, session);
	await upsertSlot(owner, preset, slot, null, session);
	return { ...def, favourite: false, item: null, random: true };
}

export async function unequipSlot(
	owner: Owner,
	preset: number,
	slot: number,
	session?: ClientSession
) {
	const def = assertSlot(preset, slot);
	await LoadoutSlotModel.deleteOne(
		{ preset, slot, userId: owner.userId },
		session ? { session } : {}
	);
	if (slot === TITLE_SLOT_ID) {
		forgetEquippedTitle(owner.userId);
	}
	return {
		...def,
		favourite: false,
		item: null,
		poolSize: null,
		random: false,
		rolled: null,
	};
}

/**
 * Take a copy off wherever its owner wears it: every preset, and every class of
 * it. A weapon, pet or mini hat slot holds that copy only, so another copy stays
 * on; every other slot holds the item, which another copy would stand in for, so
 * all of the item's slots are emptied. One transaction: it is off everywhere or
 * nowhere.
 */
export async function takeOffEverywhere(
	owner: Owner,
	inventoryId: Id
): Promise<{ cleared: number }> {
	const { userId } = owner;
	const cleared = await withTransaction(async (session) => {
		const copy = await InventoryItemModel.findOne(
			{ _id: inventoryId, userId },
			{ itemId: 1, "weapon.classType": 1 },
			{ session }
		).lean();
		if (!copy) {
			throw itemNotFound();
		}
		const { deletedCount } = await LoadoutSlotModel.deleteMany(
			copy.weapon
				? { inventoryId: copy._id, userId }
				: {
						$or: [
							{ inventoryId: copy._id },
							{ slot: { $nin: [...EXACT_COPY_SLOT_IDS] } },
						],
						itemId: copy.itemId,
						userId,
					},
			{ session }
		);
		return deletedCount;
	});
	// It may have been the worn title.
	forgetEquippedTitle(userId);
	return { cleared };
}

/** Empties a preset for the game: the slots of everyone and of each class, and
 * its weapon picks. The TF2 loadouts it wears stay (#4284): the game has no
 * Undo. The website's Clear takes them off too (./presets/edit.ts). */
export async function clearPreset(owner: Owner, preset: number) {
	if (!isUpTo(PRESET_ID_MAX, preset)) {
		throw invalidPreset();
	}
	const { userId } = owner;
	// One after the other: a game event runs this in its transaction.
	const slots = await LoadoutSlotModel.deleteMany({
		preset: { $in: layersOf(preset) },
		userId,
	});
	forgetEquippedTitle(userId);
	return { cleared: slots.deletedCount };
}

/**
 * Writes the preset in use as it is, with the time of the choice, so an older
 * switch from a game server that arrives later does not win. The caller knows
 * that the preset exists. In a transaction pass its session: the write waits
 * for it otherwise.
 */
export async function saveActivePreset(
	owner: Owner,
	preset: number,
	session?: ClientSession
): Promise<void> {
	await ProfileModel.updateOne(
		{ userId: owner.userId },
		{
			$set: {
				"gameSettings.loadoutPreset": preset,
				"gameSettingsUpdatedAt.loadoutPreset": new Date(),
			},
		},
		session ? { session } : {}
	);
	// Another preset may hold another title (or none).
	forgetEquippedTitle(owner.userId);
}

/** The player's own choice of a preset. */
export async function setActivePreset(owner: Owner, preset: number) {
	if (!isUpTo(PRESET_ID_MAX, preset)) {
		throw invalidPreset();
	}
	const { userId } = owner;
	await assertOwnPreset(userId, preset);
	await saveActivePreset(owner, preset);
	// What a class would go back to (./presets/moments.ts) is this one now.
	await LoadoutPresetsModel.updateOne(
		{ before: { $ne: null }, userId },
		{ $set: { before: null } }
	);
	return { preset };
}
