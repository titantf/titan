// Which of two rolls of a chest a Golden Key keeps (#1050).
import { ITEM_QUALITIES, type ItemQuality } from "@hype/contracts/items";
import type { StoreItem } from "@hype/db";

/** Higher rarity first, then the higher price (Golden Key, #1050). */
export function betterDrop<T extends Pick<StoreItem, "price" | "quality">>(
	a: T,
	b: T
): T {
	const rank = (i: T) => ITEM_QUALITIES.indexOf(i.quality as ItemQuality);
	if (rank(a) !== rank(b)) {
		return rank(b) > rank(a) ? b : a;
	}
	return (b.price ?? 0) > (a.price ?? 0) ? b : a;
}

/** What one roll of a chest gave. */
export interface ChestRoll {
	/** A Pet Egg that came in place of the item (#3609). */
	egg?: boolean;
	reward: Pick<StoreItem, "price" | "quality">;
	/** Effect id of a title that came out Unusual (#1449). */
	unusual?: number;
}

/** What makes a roll special apart from its rarity: Unusual, then an egg. */
function luckOf({ egg, unusual }: ChestRoll): number {
	if (unusual !== undefined) {
		return 2;
	}
	return egg ? 1 : 0;
}

/**
 * The roll a Golden Key keeps: the rarer item (`betterDrop`); of two items of
 * one rarity an Unusual title goes before a Pet Egg (which has no price), and
 * both go before the higher price.
 */
export function betterRoll<T extends ChestRoll>(a: T, b: T): T {
	const luck = luckOf(b) - luckOf(a);
	if (a.reward.quality === b.reward.quality && luck !== 0) {
		return luck > 0 ? b : a;
	}
	return betterDrop(a.reward, b.reward) === a.reward ? a : b;
}
