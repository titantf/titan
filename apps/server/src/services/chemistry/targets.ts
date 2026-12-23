// Which items a Chemistry Set may name, and how a dropped set picks one.
// Allowed: base items (no parent) of a quality that is neither crafted nor
// staff-only, that are not chests, sets, medals, trash or battle passes, are not
// currency-like, whose function mints nothing (credits, gems, XP, other
// items) and that are not meant to be used (consumables and anything a use
// path accepts: a crafted rarity is a collectable, #821).
import { BOUNTY_HEAD_ITEM_TYPE } from "@hype/contracts/bounty-head-item";
import { CHEMISTRY_SET_TYPE } from "@hype/contracts/chemistry-rules";
import { CRAFTED_QUALITIES, STAFF_QUALITIES } from "@hype/contracts/items";
import { MEDAL_ITEM_TYPE } from "@hype/contracts/medal-items";
import {
	InventoryItemModel,
	StoreItemModel,
	VOTING_TICKET_LEGACY_ITEM_ID,
} from "@hype/db";
import { pickWeighted } from "@hype/db/lib/fair";
import { escapeRegex } from "@hype/db/lib/text";

import { isUsableItem, usableClauses } from "../inventory/collectables";
import type { ClientSession, Id, StoreItemDoc } from "../inventory/items";
import { cached } from "../stats/cache";

/** Item types a set can never name. */
export const EXCLUDED_TARGET_TYPES = [
	"Battle Pass",
	BOUNTY_HEAD_ITEM_TYPE,
	"Chest",
	CHEMISTRY_SET_TYPE,
	"Display",
	MEDAL_ITEM_TYPE,
	"Trash",
] as const;

/**
 * Item functions that mint value or open into other items: gift cards, EXP
 * packs, refunds, Titan+ passes, mystery bundles, chests, fragments, backpack
 * expanders, egg baskets, anything naming credits, gems or XP.
 */
export const MINTING_FUNCTION_RE =
	/gift|exppack|refund|plus|mystery|chest|fragment|expander|egg|credit|gem|xp/i;

/** Currency-like items by legacy id (voting tickets) and by name. */
export const CURRENCY_LIKE_LEGACY_IDS = [VOTING_TICKET_LEGACY_ITEM_ID] as const;
export const CURRENCY_LIKE_NAMES = ["Dust"] as const;

const NOT_TARGET_QUALITIES: readonly string[] = [
	...CRAFTED_QUALITIES,
	...STAFF_QUALITIES,
];

export interface TargetLike {
	function?: string | null;
	legacyId?: unknown;
	name: string;
	parentId?: unknown;
	quality?: string | null;
	type?: string | null;
}

/** Whether a Chemistry Set may name this item (the rule; the filter below matches it). */
export function isAllowedTarget(def: TargetLike): boolean {
	return !(
		def.parentId ||
		NOT_TARGET_QUALITIES.includes(def.quality ?? "Common") ||
		(EXCLUDED_TARGET_TYPES as readonly string[]).includes(def.type ?? "") ||
		MINTING_FUNCTION_RE.test(def.function ?? "") ||
		isUsableItem(def) ||
		(CURRENCY_LIKE_LEGACY_IDS as readonly unknown[]).includes(def.legacyId) ||
		(CURRENCY_LIKE_NAMES as readonly string[]).includes(def.name)
	);
}

/** Mongo filter equivalent to `isAllowedTarget`. */
export const allowedTargetFilter = (): Record<string, unknown> => ({
	$nor: usableClauses(),
	function: { $not: MINTING_FUNCTION_RE },
	legacyId: { $nin: [...CURRENCY_LIKE_LEGACY_IDS] },
	name: { $nin: [...CURRENCY_LIKE_NAMES] },
	parentId: null,
	quality: { $nin: NOT_TARGET_QUALITIES },
	type: { $nin: [...EXCLUDED_TARGET_TYPES] },
});

/** Search allowed targets by name (the shop picker and the staff grant). */
export function searchTargets(q: string, limit = 20): Promise<StoreItemDoc[]> {
	return StoreItemModel.find({
		...allowedTargetFilter(),
		name: {
			$nin: [...CURRENCY_LIKE_NAMES],
			$options: "i",
			$regex: escapeRegex(q),
		},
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

/** How long the "widely owned" weights are reused (computed only on a drop). */
export const TARGET_WEIGHTS_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * Owners per item definition across every inventory. Heavy (a pass over the
 * whole collection), so it runs only when a set actually drops and is cached.
 */
function ownersPerItem(): Promise<Map<string, number>> {
	return cached(
		"chemistry:owners-per-item",
		TARGET_WEIGHTS_TTL_MS,
		async () => {
			const rows = await InventoryItemModel.aggregate<{
				_id: unknown;
				owners: number;
			}>([
				{ $group: { _id: { item: "$itemId", user: "$userId" } } },
				{ $group: { _id: "$_id.item", owners: { $sum: 1 } } },
			]).allowDiskUse(true);
			return new Map(rows.map((r) => [String(r._id), r.owners]));
		}
	);
}

/**
 * The target of a dropped set: an allowed item, weighted by how many players
 * own it (widely owned items are likelier, so a set names something its
 * finder can collect). Without any owner data: any allowed item the shop
 * sells. Null when nothing qualifies.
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
