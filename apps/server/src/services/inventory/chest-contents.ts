// What a chest can give, before it is opened (#125). Read-only and public:
// a chest definition's pools are the same for every player. Every pool comes
// from `chestDropFilter` + `dropCandidates`, the exact filter `openChest`
// draws from, so the list and the opening can never disagree. The odds of an
// Unusual title or gravestone (#1449, #1722) come from ./unusual.ts, which rolls them too;
// the chance of a painted item (#309) from ./found-paint.ts, the Pet Eggs
// (#3609) from ./chest-eggs.ts.
import type {
	ChestContents,
	ChestContentsPool,
} from "@hype/contracts/chest-contents";
import { ITEM_QUALITIES, type ItemQuality } from "@hype/contracts/items";
import { StoreItemModel } from "@hype/db";

import { toItemDefView } from "./catalog";
import { chestEggOdds } from "./chest-eggs";
import { CHEST_UPGRADE_CHANCE_PCT } from "./chest-reel";
import { chestDropFilter, rollsNextRarity } from "./chests";
import { InventoryError } from "./errors";
import { paintedChance } from "./found-paint";
import { dropCandidates, type Id, type StoreItemDoc } from "./items";
import { chestWeaponOdds, poolShare } from "./random-weapons/chest";
import { getRandomWeaponSettings } from "./random-weapons/settings";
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
 * rarity, or (CHEST_UPGRADE_CHANCE_PCT) from the next one when there is one; a
 * seasonal chest from one fixed pool. Each pool is drawn uniformly. The weapons with random
 * stats (#1838) and the Pet Eggs (#3609) of a plain chest take their chance
 * from both pools alike. The eggs are the ones of a chest made today.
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
	const upgrade = rollsNextRarity(chest) ? chestDropFilter(chest, true) : null;
	const [settings, eggs] = await Promise.all([
		getRandomWeaponSettings(),
		chestEggOdds(chest),
	]);
	const share = poolShare(chest, settings) - (eggs?.chancePct ?? 0) / 100;
	const all = [base, ...(upgrade ? [upgrade] : [])].map((filter) =>
		dropCandidates(filter)
	);
	const [pools, unusual, paintedChancePct] = await Promise.all([
		Promise.all([
			pool(
				"base",
				base,
				share * (upgrade ? 100 - CHEST_UPGRADE_CHANCE_PCT : 100)
			),
			...(upgrade
				? [pool("upgrade", upgrade, share * CHEST_UPGRADE_CHANCE_PCT)]
				: []),
		]),
		unusualOdds(all),
		paintedChance(all),
	]);
	return {
		chest: toItemDefView(chest),
		eggs,
		paintedChancePct,
		pools,
		randomWeapon: chestWeaponOdds(chest, settings),
		unusual,
	};
}
