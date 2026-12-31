// Which items a Chemistry Set may name, and how a dropped set picks one.
// Allowed: base items (no parent) of a quality that is neither crafted,
// staff-only nor Iconic (one moment, #299), that are not chests, sets, medals,
// custom weapons (a crafted one would have no values, #5184), robot heads, pets (their eggs and food too), trash or battle
// passes, do not
// stay with the player who earned them (a look, #438), are not a title the
// site hands out (`titleKey`: a set would use it up, #843) or another reward
// that is only earned (#2019), are not currency-like, whose function mints nothing (credits, gems, XP, other
// items) and that are not meant to be used (consumables and anything a use
// path accepts: a crafted rarity is a collectable, #821).
import { BOUNTY_HEAD_ITEM_TYPE } from "@hype/contracts/bounty-head-item";
import { CHEMISTRY_SET_TYPE } from "@hype/contracts/chemistry-rules";
import { HUNT_CARD_TYPE } from "@hype/contracts/hunt";
import {
	isEarnedReward,
	type KeepsakeFields,
	REWARD_TYPES,
} from "@hype/contracts/item-schema";
import {
	CRAFTED_QUALITIES,
	MOMENT_QUALITIES,
	STAFF_QUALITIES,
} from "@hype/contracts/items";
import { MEDAL_ITEM_TYPE } from "@hype/contracts/medal-items";
import { PET_ITEM_TYPES } from "@hype/contracts/pets";
import {
	InventoryItemModel,
	ITEM_OWNER_COUNT_ID,
	ItemOwnerCountModel,
	itemSearchFilter,
	type mongoose,
	StoreItemModel,
	VOTING_TICKET_LEGACY_ITEM_ID,
} from "@hype/db";
import { pickWeighted } from "@hype/db/lib/fair";
import {
	KEPT_WEAPON_ITEM_TYPE,
	ROBOT_HEAD_ITEM_TYPE,
} from "@hype/game-contract";

import { isUsableItem, usableClauses } from "../inventory/collectables";
import type { ClientSession, Id, StoreItemDoc } from "../inventory/items";
import { EARNED_LOOKS, staysWithOwner } from "../medals/locked";

/** Item types a set can never name. */
export const EXCLUDED_TARGET_TYPES = [
	"Art Piece",
	"Artwork",
	"Battle Pass",
	"Blueprint",
	BOUNTY_HEAD_ITEM_TYPE,
	"Chest",
	CHEMISTRY_SET_TYPE,
	"Display",
	HUNT_CARD_TYPE,
	KEPT_WEAPON_ITEM_TYPE,
	MEDAL_ITEM_TYPE,
	...PET_ITEM_TYPES,
	ROBOT_HEAD_ITEM_TYPE,
	"Trash",
] as const;

/**
 * Item functions that mint value or open into other items: gift cards, EXP
 * packs, refunds, Titan+ passes, mystery bundles, chests, fragments, backpack
 * expanders, egg baskets, anything naming credits, gems or XP.
 */
export const MINTING_FUNCTION_RE =
	/gift(?!ing_man)|exppack|refund|plus|mystery|chest|fragment|expander|egg|credit|gem|xp/i;

/** Currency-like items by legacy id (voting tickets) and by name. */
export const CURRENCY_LIKE_LEGACY_IDS = [VOTING_TICKET_LEGACY_ITEM_ID] as const;
export const CURRENCY_LIKE_NAMES = ["Dust"] as const;

const NOT_TARGET_QUALITIES: readonly string[] = [
	...CRAFTED_QUALITIES,
	...MOMENT_QUALITIES,
	...STAFF_QUALITIES,
];

export interface TargetLike extends KeepsakeFields {
	function?: string | null;
	legacyId?: unknown;
	name: string;
	parentId?: unknown;
	quality?: string | null;
}

/** `isEarnedReward` as a query. */
const EARNED_REWARD = {
	isGiftable: false,
	isMarketable: false,
	isTradable: false,
	price: { $in: [0, null] },
	type: { $in: [...REWARD_TYPES] },
};

/** Whether a Chemistry Set may name this item (the rule; the filter below matches it). */
export function isAllowedTarget(def: TargetLike): boolean {
	return !(
		def.parentId ||
		def.titleKey ||
		isEarnedReward(def) ||
		NOT_TARGET_QUALITIES.includes(def.quality ?? "Common") ||
		(EXCLUDED_TARGET_TYPES as readonly string[]).includes(def.type ?? "") ||
		MINTING_FUNCTION_RE.test(def.function ?? "") ||
		isUsableItem(def) ||
		staysWithOwner(def) ||
		(CURRENCY_LIKE_LEGACY_IDS as readonly unknown[]).includes(def.legacyId) ||
		(CURRENCY_LIKE_NAMES as readonly string[]).includes(def.name)
	);
}

/** Mongo filter equivalent to `isAllowedTarget`. */
export const allowedTargetFilter = (): Record<string, unknown> => ({
	$nor: [...usableClauses(), EARNED_REWARD],
	function: { $not: MINTING_FUNCTION_RE },
	legacyId: { $nin: [...CURRENCY_LIKE_LEGACY_IDS, ...EARNED_LOOKS] },
	name: { $nin: [...CURRENCY_LIKE_NAMES] },
	parentId: null,
	quality: { $nin: NOT_TARGET_QUALITIES },
	titleKey: { $in: [null, ""] },
	type: { $nin: [...EXCLUDED_TARGET_TYPES] },
});

/** Search allowed targets by name (the shop picker and the staff grant). */
export function searchTargets(q: string, limit = 20): Promise<StoreItemDoc[]> {
	return StoreItemModel.find({
		...allowedTargetFilter(),
		...itemSearchFilter(q),
	})
		.sort({ name: 1, _id: 1 })
		.limit(limit)
		.maxTimeMS(2000)
		.lean<StoreItemDoc[]>();
}

/** Load an item and check a set may name it. Null when it may not. */
export async function loadAllowedTarget(
	itemId: Id,
	session?: ClientSession
): Promise<StoreItemDoc | null> {
	const def = await StoreItemModel.findById(itemId, null, {
		session,
	}).lean<StoreItemDoc>();
	return def && isAllowedTarget(def) ? def : null;
}

/** How old the owner count may get before the job counts again. */
export const OWNER_COUNT_MAX_AGE_MS = 6 * 60 * 60 * 1000;
/** One item is counted in about a second at most; it is stopped after this. */
const ITEM_COUNT_MAX_MS = 60 * 1000;

/**
 * Counts how many players own each item and stores it (the job
 * `count-item-owners`). A pass over every inventory: never call it from a
 * request (#1721: one bonus set held a chest opening for two minutes).
 * One item after the other over the {itemId, userId, quantity} index: a single
 * group of every item and player read all the inventory documents for two to
 * four minutes (#1459). Null when the stored count is still recent.
 */
export async function countItemOwners(
	now: Date = new Date(),
	signal?: AbortSignal
): Promise<number | null> {
	const stored = await ItemOwnerCountModel.findById(ITEM_OWNER_COUNT_ID, {
		countedAt: 1,
	}).lean();
	const age = stored ? now.getTime() - stored.countedAt.getTime() : null;
	if (age !== null && age < OWNER_COUNT_MAX_AGE_MS) {
		return null;
	}
	const itemIds: (mongoose.Types.ObjectId | null)[] =
		await InventoryItemModel.distinct("itemId");
	const items: { itemId: mongoose.Types.ObjectId; owners: number }[] = [];
	for (const itemId of itemIds) {
		signal?.throwIfAborted();
		if (!itemId) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one item at a time keeps the count light on the database
		const [row] = await InventoryItemModel.aggregate<{ owners: number }>([
			{ $match: { itemId } },
			{ $group: { _id: "$userId" } },
			{ $count: "owners" },
		])
			.allowDiskUse(true)
			.option({ maxTimeMS: ITEM_COUNT_MAX_MS });
		// Null when the last copy went away since the list of items was read.
		if (row) {
			items.push({ itemId, owners: row.owners });
		}
	}
	await ItemOwnerCountModel.updateOne(
		{ _id: ITEM_OWNER_COUNT_ID },
		{ $set: { countedAt: now, items } },
		{ upsert: true }
	);
	return items.length;
}

/** Owners per item, as last counted; empty before the first count. */
async function ownersPerItem(): Promise<Map<string, number>> {
	const stored = await ItemOwnerCountModel.findById(ITEM_OWNER_COUNT_ID, {
		items: 1,
	}).lean();
	return new Map(
		(stored?.items ?? []).map((row) => [String(row.itemId), row.owners])
	);
}

/**
 * The target of a dropped set: an allowed item, weighted by how many players
 * own it (widely owned items are likelier, so a set names something its
 * finder can collect), read off the stored count. Before the first count: any
 * allowed item the shop sells. Null when nothing qualifies.
 */
export async function rollDropTarget(
	rand?: number
): Promise<StoreItemDoc | null> {
	const owners = await ownersPerItem();
	const allowed = await StoreItemModel.find(allowedTargetFilter())
		.select({ _id: 1 })
		.lean();
	const weighted = allowed
		.map((d) => ({ id: d._id, weight: owners.get(String(d._id)) ?? 0 }))
		.filter((d) => d.weight > 0);
	if (weighted.length > 0) {
		const pick = pickWeighted(weighted, (d) => d.weight, rand);
		return StoreItemModel.findById(pick.id).lean<StoreItemDoc>();
	}
	const priced = await StoreItemModel.find({
		...allowedTargetFilter(),
		price: { $gt: 0 },
	})
		.select({ _id: 1 })
		.lean();
	if (priced.length === 0) {
		return null;
	}
	const pick = pickWeighted(priced, () => 1, rand);
	return StoreItemModel.findById(pick._id).lean<StoreItemDoc>();
}
