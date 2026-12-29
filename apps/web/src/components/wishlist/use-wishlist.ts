"use client";

// The hearts of the wishlist (#4987). Every heart on the page reads one list
// of ids, and the server keeps one row per player and item, so a press that
// the network sends twice is harmless.
import type { WishIds, WishResult } from "@hype/contracts/wishlist";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { FAVOURITES_KEY } from "@/components/commerce/favourites";
import { toastError } from "@/components/commerce/use-api-error";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

import { toggledIds } from "./wish-ids";

/** Everything about wishlists: under the shop's key, read again after a buy. */
export const WISHLIST_KEY = ["commerce", "wishlist"] as const;
export const WISH_IDS_KEY = [...WISHLIST_KEY, "ids"] as const;

/** One after another: the last press on a heart is the one that stays. */
const HEART_KEY = ["wishlist-heart"] as const;

const IDS_STALE_MS = 60_000;

/** The items on the signed-in player's wishlist (nothing when signed out). */
export function useWishIds() {
	const { data: me } = useMe();
	return useQuery({
		enabled: Boolean(me),
		queryFn: () => api.get<WishIds>("/api/commerce/wishlist/ids"),
		queryKey: WISH_IDS_KEY,
		staleTime: IDS_STALE_MS,
	});
}

/** Reads every wishlist on the page again, and the shop's wishlist filter. */
export function useRefreshWishlist() {
	const queryClient = useQueryClient();
	return () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: WISHLIST_KEY }),
			queryClient.invalidateQueries({ queryKey: FAVOURITES_KEY }),
		]);
}

interface ToggleVars {
	itemId: string;
	on: boolean;
}

/** Put an item on the list or take it off; the heart changes at once. */
export function useToggleWish() {
	const queryClient = useQueryClient();
	const refresh = useRefreshWishlist();
	const show = ({ itemId, on }: ToggleVars) =>
		queryClient.setQueryData<WishIds>(WISH_IDS_KEY, (list) =>
			list ? { ...list, ids: toggledIds(list.ids, itemId, on) } : list
		);
	return useMutation<WishResult, Error, ToggleVars>({
		meta: { refreshed: true },
		mutationFn: ({ itemId, on }) => {
			const path = `/api/commerce/wishlist/items/${itemId}`;
			return on ? api.put<WishResult>(path) : api.delete<WishResult>(path);
		},
		mutationKey: HEART_KEY,
		onError: (error, { itemId, on }) => {
			// Only this heart: another one may have changed since.
			show({ itemId, on: !on });
			toastError(error);
		},
		onMutate: async (press) => {
			await queryClient.cancelQueries({ queryKey: WISH_IDS_KEY });
			show(press);
		},
		// A list read before the last press is saved would undo that heart.
		onSettled: () =>
			queryClient.isMutating({ mutationKey: HEART_KEY }) > 1
				? undefined
				: refresh(),
		scope: { id: "wishlist-heart" },
	});
}
