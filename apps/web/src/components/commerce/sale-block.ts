import type { SaleRules } from "@hype/contracts/commerce";
import { hasActivePlus } from "@hype/contracts/plus-support";

export type SaleBlock = "ended" | "notYet" | "plus" | "soldOut";

/**
 * The last moment an item can be bought (epoch ms). `endsAt` is the first
 * moment it cannot: a sale that ends on Jan 1 at 00:00 has Dec 31 as its last
 * day.
 */
export const lastSaleMoment = (endsAt: string): number =>
	Date.parse(endsAt) - 1;

/**
 * Why a player cannot buy `copies` of an item now (#1811, #312), or null when
 * they can. `plusUntil`: when the player's Titan+ ends.
 */
export function saleBlockOf(
	rules: SaleRules | undefined,
	plusUntil: string | null | undefined,
	copies = 1
): SaleBlock | null {
	if (!rules) {
		return null;
	}
	if (rules.left !== null && rules.left < copies) {
		return "soldOut";
	}
	if (rules.endsAt !== null && Date.parse(rules.endsAt) <= Date.now()) {
		return "ended";
	}
	if (rules.startsAt !== null && Date.parse(rules.startsAt) > Date.now()) {
		return "notYet";
	}
	return rules.plusOnly && !hasActivePlus(plusUntil) ? "plus" : null;
}

/** Whether the shop sells it now, to Titan+ players at least. */
export function isOnSale(
	shop: { saleRules?: SaleRules | undefined } | null
): boolean {
	const block = shop && saleBlockOf(shop.saleRules, null);
	return shop !== null && (block === null || block === "plus");
}
