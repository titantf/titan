"use client";

import type { OwnedWearablesResponse } from "@hype/contracts/inventory";
import { useQuery } from "@tanstack/react-query";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { INVENTORY_KEY } from "./hooks";
import type { LoadoutResponse } from "./types";

export const LOADOUT_KEY = [...INVENTORY_KEY, "loadout"] as const;

/** Every slot of the eight loadouts, and the one in use. */
export const useLoadout = () =>
	useQuery({
		queryFn: () => api.get<LoadoutResponse>("/api/inventory/loadout"),
		queryKey: LOADOUT_KEY,
	});

const byItem = ({ activePreset, items }: OwnedWearablesResponse) => ({
	activePreset,
	items: new Map(items.map((item) => [item.itemId, item])),
});

/**
 * The player's items that can be equipped, by item id, and where each is
 * worn (#1498). Undefined until known, and when signed out.
 */
export function useOwnedWearables() {
	const { data: me } = useMe();
	return useQuery({
		enabled: Boolean(me),
		queryFn: () =>
			api.get<OwnedWearablesResponse>("/api/inventory/loadout/owned"),
		queryKey: [...INVENTORY_KEY, "loadout-owned"],
		select: byItem,
		// One read serves every tile of the shop's pages.
		staleTime: 30_000,
	}).data;
}
