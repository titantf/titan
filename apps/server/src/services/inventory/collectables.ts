// Collectable tiers (#821). Titanium (staff grants), Holy, Divine and Grand
// (Chemistry crafts) and crafted Sacred variants are collectables: they are
// shown, kept, traded and worn as cosmetics, but never used. The rule, in
// one place:
// - no collectable is consumed, used, opened or applied (game `store.consume`
//   and `store.use`, website use and chest open) and none fills a consumable
//   slot (`assertNotCollectable`, code COLLECTABLE);
// - "Random Item" loadout rolls never pick one (`collectableClauses`);
// - no collectable variant is ever made of a usable item (a consumable, a
//   chest, a fragment or anything a use path accepts): Chemistry Sets cannot
//   name one and Titanium grants refuse it (`isUsableItem`).
// Drop pools and the shop already exclude them (./variants `droppableFilter`).
// Every refusal logs `inventory.collectable_refused` (the live proof).
import {
	CRAFTED_ONLY_QUALITIES,
	isCraftedQuality,
	STAFF_QUALITIES,
} from "@hype/contracts/items";
import { RED_PACKET_FUNCTION } from "@hype/contracts/lunar-new-year";
import { SHELF_EXPANDER_FUNCTION } from "@hype/contracts/market-limits";
import { escapeRegex } from "@hype/db/lib/text";
import {
	CHEAT_CODE_FUNCTION_PREFIX,
	CONSUMABLE_FUNCTIONS,
	FRAGMENT_ROLLS,
} from "@hype/game-contract";

import { logEvent } from "../../lib/request-log";
import { SEASONAL_CHESTS } from "./catalog";
import { InventoryError } from "./errors";
import { TIME_CAPSULE_FUNCTION } from "./time-capsule";

/** Qualities that are collectable on any definition. */
export const COLLECTABLE_QUALITIES: readonly string[] = [
	...STAFF_QUALITIES,
	...CRAFTED_ONLY_QUALITIES,
];

interface TierLike {
	_id?: unknown;
	parentId?: unknown;
	quality?: string | null;
}

/**
 * A collectable tier: Titanium, Holy, Divine or Grand, or a crafted Sacred
 * variant (a standalone Sacred item is an ordinary, usable item).
 */
export const isCollectableTier = (def: TierLike): boolean =>
	COLLECTABLE_QUALITIES.includes(def.quality ?? "") ||
	(Boolean(def.parentId) && isCraftedQuality(def.quality));

/**
 * Mongo clauses (any of) matching `isCollectableTier`; `prefix` for a looked
 * up definition (`"item."`).
 */
export const collectableClauses = (prefix = ""): Record<string, unknown>[] => [
	{ [`${prefix}quality`]: { $in: [...COLLECTABLE_QUALITIES] } },
	{
		[`${prefix}parentId`]: { $type: "objectId" },
		[`${prefix}quality`]: "Sacred",
	},
];

/**
 * Functions a use path accepts: in-game consumables (`store.consume`), chests
 * and fragments, and the website/game `use` handlers (shelf expanders,
 * refunds, the mystery bundle, the Quest Alter, the Golden Key, gift cards,
 * EXP packs and cheat codes, and the website's red packet). Pinned to
 * `kindOfUse` by collectables.test.ts.
 */
const USE_FUNCTIONS: readonly string[] = [
	"Chest",
	...Object.keys(SEASONAL_CHESTS),
	TIME_CAPSULE_FUNCTION,
	...Object.keys(FRAGMENT_ROLLS),
	...CONSUMABLE_FUNCTIONS,
	SHELF_EXPANDER_FUNCTION,
	"Item_Mystery",
	"Item_QuestAlter",
	"Item_Refund",
	RED_PACKET_FUNCTION,
];

/** Item functions of usable items (exact names, gift/EXP families, cheat codes). */
export const USABLE_FUNCTION_RE = new RegExp(
	`^(?:${USE_FUNCTIONS.map(escapeRegex).join("|")})$|Item_Gift|Item_EXPPack|^${escapeRegex(CHEAT_CODE_FUNCTION_PREFIX)}`,
	"i"
);

/** Item types that are used up in game (legacy `Consumable` types). */
export const USABLE_TYPE_RE = /Consumable/i;

interface UsableLike {
	function?: string | null;
	type?: string | null;
}

/** An item meant to be used (consumed, opened or applied), not just shown. */
export const isUsableItem = (def: UsableLike): boolean =>
	USABLE_TYPE_RE.test(def.type ?? "") ||
	USABLE_FUNCTION_RE.test(def.function ?? "");

/** Mongo clauses (any of) matching `isUsableItem`. */
export const usableClauses = (): Record<string, unknown>[] => [
	{ type: { $regex: USABLE_TYPE_RE } },
	{ function: { $regex: USABLE_FUNCTION_RE } },
];

/** What a refused player reads. */
export const collectableMessage = (def: TierLike): string =>
	`${def.quality ?? "This"} items are collectables: keep, trade or show them, but they cannot be used or put in a consumable slot. The item was not used.`;

/** Where a collectable was refused (log field). */
export type CollectableRefusal =
	"chest" | "consume" | "craft" | "equip" | "titanium" | "use" | "variant";

/** One log line per refusal: `inventory.collectable_refused`. */
export function logCollectableRefused(
	def: TierLike,
	where: CollectableRefusal
): void {
	logEvent("info", {
		action: "inventory.collectable_refused",
		itemId: def._id ? String(def._id) : null,
		quality: def.quality ?? null,
		where,
	});
}

/**
 * Refuse a `quality` variant of a usable `base`: it would be a collectable
 * that can never be used (400 USABLE_ITEM). `findOrCreateVariant` checks it,
 * so no Titanium grant, Chemistry craft or later variant maker makes one.
 */
export function assertVariantAllowed(
	base: UsableLike & { _id?: unknown; name?: string | null },
	quality: string,
	where: CollectableRefusal
): void {
	if (
		isCollectableTier({ parentId: base._id ?? true, quality }) &&
		isUsableItem(base)
	) {
		logCollectableRefused({ _id: base._id, quality }, where);
		throw new InventoryError(
			400,
			"USABLE_ITEM",
			`${base.name ?? "This item"} is meant to be used, so it has no ${quality} copy: ${quality} only goes on items that are kept, worn or shown.`
		);
	}
}

/** Refuse a use (or consumable equip) of a collectable tier: 400 COLLECTABLE. */
export function assertNotCollectable(
	def: TierLike,
	where: CollectableRefusal
): void {
	if (isCollectableTier(def)) {
		logCollectableRefused(def, where);
		throw new InventoryError(400, "COLLECTABLE", collectableMessage(def));
	}
}
