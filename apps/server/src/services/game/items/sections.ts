// Snapshot section `inventory` (private) of the items domain. The `loadout`
// section is in ./loadout-section.ts. Both loaders are deterministic: they only
// read stored state and emit keys in a fixed order, so the snapshot ETag is
// stable.
import { failChanceOf } from "@hype/contracts/item-fail-chance";
import { InventoryItemModel, StoreItemModel } from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";
import type { InventorySection } from "@hype/game-contract";

import { isCollectableTier } from "../../inventory";
import { oid, ownedCounts } from "../../inventory/owned-counts";
import type { SectionLoadCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import { type ItemDefLike, itemRefOf } from "./common";
import { safeSteamTradeUrl } from "./trade";

/**
 * Legacy hard-coded perk items (`titan/item/loadout/function.sp:52`). They are
 * passive whatever type staff give them.
 */
export const PERK_ITEM_IDS = { spoiler: 142 } as const;

const sortedRecord = (entries: Map<string, number>) =>
	Object.fromEntries(
		[...entries.entries()].sort(([a], [b]) => (a < b ? -1 : 1))
	);

/** An item that works while it is owned, without a loadout slot (#308). */
const isPassive = (def: ItemDefLike): boolean =>
	def.type === "Passive" || def.legacyId === PERK_ITEM_IDS.spoiler;

/**
 * How many copies the player has (`used`), and how many of each item work: a
 * present does nothing until its owner unwraps it (#1351). The plugins read
 * their lists again when a count changes, so a present is in none (#4060). The
 * counts come from the index and the presents from a small one
 * of their own: a sum over `wrap` opened every copy of the backpack, on every
 * join (#2928).
 */
async function ownCopies(userId: ObjectId) {
	const counts = await ownedCounts(InventoryItemModel, userId);
	const presents = await InventoryItemModel.find(
		{ userId, "wrap.by": { $type: "objectId" } },
		{ _id: 0, itemId: 1 }
	).lean();
	const wrapped = new Map<string, number>();
	for (const { itemId } of presents) {
		const key = String(itemId);
		wrapped.set(key, (wrapped.get(key) ?? 0) + 1);
	}
	const working = new Map<string, number>();
	let used = 0;
	for (const [itemId, n] of counts) {
		used += n;
		const left = n - (wrapped.get(itemId) ?? 0);
		if (left > 0) {
			working.set(itemId, left);
		}
	}
	return { used, working };
}

export async function loadInventorySection(
	ctx: SectionLoadCtx
): Promise<InventorySection> {
	if (!(ctx.userId && ctx.profile)) {
		return {
			byType: {},
			consumables: {},
			maxSlots: 0,
			passives: {},
			perks: { spoiler: false },
			hasSteamTradeUrl: false,
			used: 0,
		};
	}
	const { used, working } = await ownCopies(ctx.userId);
	// A copy whose item id is empty or damaged has no item: without this it threw
	// and the player lost the whole part (#4232).
	const itemIds = [...working.keys()].filter(isObjectIdString).map(oid);
	const defs = await StoreItemModel.find(
		{ _id: { $in: itemIds } },
		{
			failChance: 1,
			function: 1,
			legacyId: 1,
			parentId: 1,
			quality: 1,
			type: 1,
		}
	).lean<
		(ItemDefLike & {
			_id: ObjectId;
			failChance?: number | null;
			parentId?: unknown;
		})[]
	>();
	const defById = new Map(defs.map((d) => [String(d._id), d]));
	const byType = new Map<string, number>();
	const consumables = new Map<string, number>();
	const failChances = new Map<string, number>();
	const passives = new Map<string, number>();
	let spoiler = false;
	for (const [itemId, n] of working) {
		const def = defById.get(itemId);
		if (!def) {
			continue;
		}
		const type = def.type ?? "";
		byType.set(type, (byType.get(type) ?? 0) + n);
		// Collectable tiers are never used (#821): titan-consumables skips them.
		if (type === "Consumable" && !isCollectableTier(def)) {
			const ref = itemRefOf(def);
			consumables.set(ref, (consumables.get(ref) ?? 0) + n);
			const failChance = failChanceOf(def);
			if (failChance > 0) {
				failChances.set(ref, failChance);
			}
		}
		if (isPassive(def)) {
			passives.set(itemRefOf(def), n);
			spoiler ||= def.legacyId === PERK_ITEM_IDS.spoiler;
		}
	}
	return {
		byType: sortedRecord(byType),
		consumables: sortedRecord(consumables),
		...(failChances.size > 0 ? { failChances: sortedRecord(failChances) } : {}),
		maxSlots: Math.max(0, Math.trunc(Number(ctx.profile.maxSlots ?? 0))),
		passives: sortedRecord(passives),
		perks: { spoiler },
		hasSteamTradeUrl: safeSteamTradeUrl(ctx.profile.tradeUrl) !== "",
		used,
	};
}
