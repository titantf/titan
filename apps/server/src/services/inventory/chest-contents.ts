// What a chest can give, before it is opened (#125). Read-only and public:
// a chest definition's pools are the same for every player. Every pool comes
// from `chestDropFilter` + `dropCandidates`, the exact filter `openChest`
// draws from, so the list and the opening can never disagree. The odds of an
// Unusual title (#1449) come from ./unusual.ts, which rolls them too.
import type {
	ChestContents,
	ChestContentsPool,
} from "@hype/contracts/chest-contents";
import { ITEM_QUALITIES, type ItemQuality } from "@hype/contracts/items";
import { StoreItemModel } from "@hype/db";

import { toItemDefView } from "./catalog";
import { CHEST_UPGRADE_CHANCE_PCT } from "./chest-reel";
import { chestDropFilter } from "./chests";
import { InventoryError } from "./errors";
import { dropCandidates, type Id, type StoreItemDoc } from "./items";
import { unusualOdds } from "./unusual";

/** Items listed per pool at most; `total` still counts the whole pool. */
export const CHEST_CONTENTS_LIMIT = 300;

const rank = (quality: string) =>
	ITEM_QUALITIES.indexOf(quality as ItemQuality);

/** Rarest first, then by name. */
function byRarity(a: StoreItemDoc, b: StoreItemDoc): number {
	const diff = rank(b.quality ?? "Common") - rank(a.quality ?? "Common");
	return diff === 0 ? (a.name ?? "").localeCompare(b.name ?? "") : diff;
}

async function pool(
	kind: ChestContentsPool["kind"],
	filter: Record<string, unknown>,
	chancePct: number
): Promise<ChestContentsPool> {
	const candidates = dropCandidates(filter);
	const [total, docs] = await Promise.all([
		StoreItemModel.countDocuments(candidates),
		StoreItemModel.find(candidates)
			.sort({ name: 1, _id: 1 })
			.limit(CHEST_CONTENTS_LIMIT)
			.lean<StoreItemDoc[]>(),
	]);
	return {
		chancePct,
		items: docs.sort(byRarity).map((item) => toItemDefView(item)),
		kind,
		total,
	};
}

/**
 * The pools of the chest definition `itemId`: a plain chest draws from its own
 * rarity, or (CHEST_UPGRADE_CHANCE_PCT) from the next one; a seasonal chest
 * from one fixed pool. Each pool is drawn uniformly.
 */
export async function chestContents(itemId: Id): Promise<ChestContents> {
	const chest = await StoreItemModel.findById(itemId).lean<StoreItemDoc>();
	if (!chest) {
		throw new InventoryError(
			404,
			"ITEM_NOT_FOUND",
			"This item does not exist."
		);
	}
	const base = chestDropFilter(chest, false);
	if (!base) {
		throw new InventoryError(400, "NOT_A_CHEST", "This item cannot be opened.");
	}
	const upgrade =
		chest.function === "Chest" ? chestDropFilter(chest, true) : null;
	const [pools, unusual] = await Promise.all([
		Promise.all([
			pool("base", base, upgrade ? 100 - CHEST_UPGRADE_CHANCE_PCT : 100),
			...(upgrade ? [pool("upgrade", upgrade, CHEST_UPGRADE_CHANCE_PCT)] : []),
		]),
		unusualOdds(
			[base, ...(upgrade ? [upgrade] : [])].map((filter) =>
				dropCandidates(filter)
			)
		),
	]);
	return { chest: toItemDefView(chest), pools, unusual };
}
