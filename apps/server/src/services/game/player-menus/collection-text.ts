// What `!collection` says about the XP of an item before it is slotted or
// taken out.
import { fullNumber } from "@hype/contracts/number-format";

import { COLLECTION_REWARDS } from "../../inventory/collection-data";

const givesXp = (quality: string) => (COLLECTION_REWARDS[quality] ?? 0) > 0;

export function xpText(xp: number, quality: string): string {
	if (xp > 0) {
		return `You get ${fullNumber(xp)} XP.`;
	}
	return givesXp(quality)
		? "It pays no XP: it paid its XP before."
		: "Items of this rarity give no XP.";
}

/** Ends with a space: the question comes after it. */
export const keepText = (quality: string): string =>
	givesXp(quality) ? "You keep the XP, but slotting it again pays none. " : "";
