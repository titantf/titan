"use client";

// Favourite shop items (owner seq 2117): a heart on every shop tile and in
// the item dialog, and a Favourites filter in the shop. The server keeps one
// row per player and item, so a toggle retried by the network is harmless.
import type {
	StoreFavouriteResult,
	StoreFavouritesResponse,
} from "@hype/contracts/commerce";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HeartIcon } from "lucide-react";

import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

import { toastError } from "./use-api-error";

export const FAVOURITES_KEY = ["commerce", "favourites"] as const;

/** The signed-in player's stars (disabled when signed out). */
export function useShopFavourites() {
	const { data: me } = useMe();
	return useQuery({
		enabled: Boolean(me),
		queryFn: () =>
			api.get<StoreFavouritesResponse>("/api/commerce/shop/favourites"),
		queryKey: FAVOURITES_KEY,
	});
}

interface ToggleVars {
	itemId: string;
	on: boolean;
}

/** What onMutate saved, so onError can put the stars back. */
interface ToggleContext {
	previous: StoreFavouritesResponse | undefined;
}

/** Star or unstar an item; the heart flips at once and rolls back on error. */
export function useToggleShopFavourite() {
	const queryClient = useQueryClient();
	return useMutation<StoreFavouriteResult, Error, ToggleVars, ToggleContext>({
		mutationFn: ({ itemId, on }) => {
			const path = `/api/commerce/shop/favourites/${itemId}`;
			return on
				? api.put<StoreFavouriteResult>(path)
				: api.delete<StoreFavouriteResult>(path);
		},
		onError: (e, _vars, context) => {
			if (context?.previous) {
				queryClient.setQueryData(FAVOURITES_KEY, context.previous);
			}
			toastError(e);
		},
		onMutate: async ({ itemId, on }) => {
			await queryClient.cancelQueries({ queryKey: FAVOURITES_KEY });
			const previous =
				queryClient.getQueryData<StoreFavouritesResponse>(FAVOURITES_KEY);
			if (previous) {
				const itemIds = previous.itemIds.filter((id) => id !== itemId);
				queryClient.setQueryData<StoreFavouritesResponse>(FAVOURITES_KEY, {
					...previous,
					itemIds: on ? [itemId, ...itemIds] : itemIds,
					items: on
						? previous.items
						: previous.items.filter((i) => i.id !== itemId),
				});
			}
			return { previous };
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: FAVOURITES_KEY }),
	});
}

/** Heart toggle. Renders nothing when signed out. */
export function FavouriteButton({
	itemId,
	className,
	withLabel = false,
}: {
	itemId: string;
	className?: string;
	withLabel?: boolean;
}) {
	const { data: me } = useMe();
	const { data } = useShopFavourites();
	const toggle = useToggleShopFavourite();
	if (!me) {
		return null;
	}
	const on = data?.itemIds.includes(itemId) ?? false;
	const label = on ? "Remove from favourites" : "Add to favourites";
	const text = on ? "Favourited" : "Favourite";
	return (
		<Button
			aria-label={label}
			aria-pressed={on}
			className={cn(on && "text-rose-500 hover:text-rose-600", className)}
			disabled={!data}
			onClick={(e) => {
				e.stopPropagation();
				toggle.mutate({ itemId, on: !on });
			}}
			size={withLabel ? "sm" : "icon-sm"}
			title={label}
			variant={withLabel ? "outline" : "ghost"}
		>
			<HeartIcon className={cn(on && "fill-current")} />
			{withLabel ? text : null}
		</Button>
	);
}
