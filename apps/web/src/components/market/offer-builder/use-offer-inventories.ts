"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { api } from "@/lib/api-client";
import type { OfferPost } from "../offer-source";
import { loadPartnerInventory } from "../offer-source";
import type { InventoryEntry, Items } from "../types";
import { MARKET_KEY } from "../use-market-action";

/**
 * The viewer's and the partner's tradable inventories, and every entry by id.
 * From a trade post the partner's side is only the post's items.
 */
export function useOfferInventories(
	partnerRef: string,
	secret: string,
	post?: OfferPost
) {
	const mine = useQuery({
		queryFn: () => api.get<Items<InventoryEntry>>("/api/market/inventory"),
		queryKey: [...MARKET_KEY, "inventory"],
	});
	const theirs = useQuery({
		queryFn: () => loadPartnerInventory(partnerRef, secret, post),
		queryKey: [...MARKET_KEY, "partner-inventory", partnerRef, secret, post],
	});

	const byId = useMemo(() => {
		const map = new Map<string, InventoryEntry>();
		for (const e of [
			...(mine.data?.items ?? []),
			...(theirs.data?.items ?? []),
		]) {
			map.set(e.inventoryItemId, e);
		}
		return map;
	}, [mine.data, theirs.data]);

	return { byId, mine, theirs };
}
