"use client";

// The items on your wishlist that the shop sells now, for the Wishlist filter
// of the shop (#4987). The hearts are in components/wishlist.
import type { StoreFavouritesResponse } from "@hype/contracts/commerce";
import { useQuery } from "@tanstack/react-query";

import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

export const FAVOURITES_KEY = ["commerce", "favourites"] as const;

/** The signed-in player's wishes in the shop (disabled when signed out). */
export function useShopFavourites() {
	const { data: me } = useMe();
	return useQuery({
		enabled: Boolean(me),
		queryFn: () =>
			api.get<StoreFavouritesResponse>("/api/commerce/shop/favourites"),
		queryKey: FAVOURITES_KEY,
	});
}
