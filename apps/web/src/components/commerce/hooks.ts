"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { INVENTORY_KEY } from "@/components/inventory/hooks";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import type { Cart, CommerceMeta } from "./types";
import { toastError } from "./use-api-error";

export const CART_KEY = ["commerce", "cart"] as const;
/**
 * My item counts (./owned-count). Under the inventory key: opening, using,
 * selling and crafting items refresh it with the inventory.
 */
export const OWNED_KEY = [...INVENTORY_KEY, "owned"] as const;

export function useCommerceMeta() {
	return useQuery({
		queryFn: () => api.get<CommerceMeta>("/api/commerce/meta"),
		queryKey: ["commerce", "meta"],
		staleTime: 5 * 60_000,
	});
}

export function useCart() {
	const { data: me } = useMe();
	return useQuery({
		enabled: Boolean(me),
		queryFn: () => api.get<Cart>("/api/commerce/cart"),
		queryKey: CART_KEY,
	});
}

/** Refresh everything a purchase can change (balances, cart, histories). */
export function useInvalidateCommerce() {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	return () =>
		Promise.all([
			invalidateMe(),
			queryClient.invalidateQueries({ queryKey: ["commerce"] }),
			// What was bought can be equipped at once (#1498).
			// OWNED_KEY sits under this key, so the counts refresh too.
			queryClient.invalidateQueries({ queryKey: INVENTORY_KEY }),
			// A bought site look (#933) shows as owned in the Loadout.
			queryClient.invalidateQueries({ queryKey: ["flair"] }),
			queryClient.invalidateQueries({ queryKey: ["wardrobe"] }),
		]);
}

export function useAddToCart() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (itemId: string) =>
			api.post<{ name: string; cart: Cart }>("/api/commerce/cart/items", {
				itemId,
			}),
		onError: (e) => toastError(e),
		onSuccess: (res) => {
			queryClient.setQueryData(CART_KEY, res.cart);
			toast.success(`${res.name} added to your cart`);
		},
	});
}

export { useAttemptKeys } from "@/lib/attempt-keys";

/**
 * What a cart checkout buys: the recipient and every line (item × quantity
 * at its price). Part of the checkout's attempt, so a changed cart never
 * reuses the key of an earlier checkout.
 */
export function cartAttempt(
	recipientId: string | null,
	cart: Cart | undefined
) {
	return {
		lines: (cart?.lines ?? []).map((line) => [
			line.item.id,
			line.quantity,
			line.unitPrice,
		]),
		recipientId,
	};
}
