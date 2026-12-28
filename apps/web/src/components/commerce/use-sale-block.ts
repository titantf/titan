"use client";

import type { SaleRules } from "@hype/contracts/commerce";

import { useMe } from "@/hooks/use-me";

import { type SaleBlock, saleBlockOf } from "./sale-block";

/** What a buy button reads while a rule keeps the player from buying. */
export const SALE_BLOCK_TEXT: Record<SaleBlock, string> = {
	ended: "Sale ended",
	notYet: "Not on sale yet",
	plus: "Titan+ only",
	soldOut: "Sold out",
};

/**
 * Why this player cannot buy the item now (#1811, #312), or null when they can.
 * Only for the buttons: the server checks the same rules on every purchase.
 */
export function useSaleBlock(rules: SaleRules | undefined): SaleBlock | null {
	const { data: me } = useMe();
	return saleBlockOf(rules, me?.profile?.plusUntil);
}
