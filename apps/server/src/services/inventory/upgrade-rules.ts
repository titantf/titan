// Which items and copies the item upgrades take (#342, #298, #265); the numbers
// are in @hype/contracts/item-upgrades. One rule for all three: what a Chemistry
// Set may name (../chemistry/targets.ts), so nothing that is used up, stands for
// money or stays with the player who earned it, of the rarities Common to
// Mythic, that can be traded.
import { SPECIAL_TYPES } from "@hype/contracts/blueprint-rules";
import { consumableKindOf } from "@hype/contracts/consumable-kinds";
import { parseEffectFunction } from "@hype/contracts/item-effect-functions";
import { itemEffectOf } from "@hype/contracts/item-effects";
import { isUpgradeQuality } from "@hype/contracts/item-upgrades";

import { isAllowedTarget, type TargetLike } from "../chemistry/targets";
import { moveBlockReason, type TradableDef } from "../market/tradable";
import { effectivePrice, isSellable } from "./catalog";
import { NOT_WRAPPED } from "./wrapped";

export type UpgradeDef = TargetLike & TradableDef;

/** A blank text item: its owner's words are saved for the item, not the copy. */
function isBlankText({ function: fn, type }: UpgradeDef): boolean {
	const spec = itemEffectOf(type);
	if (!spec?.personal) {
		return false;
	}
	const parsed = parseEffectFunction(spec, fn);
	return parsed.ok && parsed.value.text === "";
}

/** Whether copies of this item can be upgraded or go into an upgrade. */
export const isUpgradeable = (def: UpgradeDef): boolean =>
	isUpgradeQuality(def.quality ?? "Common") &&
	!SPECIAL_TYPES.has(def.type ?? "") &&
	consumableKindOf(def.type) === null &&
	// A rarity variant goes by the same rule as the item it was made from.
	isAllowedTarget({ ...def, parentId: null }) &&
	!isBlankText(def) &&
	moveBlockReason(def, "trade") === null;

/**
 * Filter part: copies that are used up, so only ones with nothing of their own.
 * Paint, a name, a kill count, an effect or being Shiny would be lost with it.
 * A pet title that is on a pet (`onPet`) is in use.
 */
export const PLAIN_COPY = {
	bountyHead: null,
	customName: null,
	customText: null,
	onPet: null,
	paint: null,
	pet: null,
	quantity: { $in: [1, null] },
	shiny: null,
	strange: null,
	"styles.0": { $exists: false },
	titleSize: null,
	unusual: null,
	weapon: null,
	...NOT_WRAPPED,
};

/**
 * What the shop's buy-back counts for a copy, in credits (cents): the price
 * now, or what was paid when that is less. 0 for one the shop does not take.
 */
export const copyBasis = (
	def: {
		function?: string | null;
		price?: number | null;
		sale?: number | null;
	},
	paidPrice?: number | null
): number =>
	isSellable(def)
		? Math.min(
				effectivePrice(def.price ?? 0, def.sale ?? 0),
				paidPrice ?? Number.POSITIVE_INFINITY
			)
		: 0;
