"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { INVENTORY_KEY } from "@/components/inventory/hooks";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { changedPrice, giftsWithNewPrice } from "./price-changed";
import type { Cart, CommerceMeta, GiftShop } from "./types";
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

/** The gift shop's items, also those of the EXP pack and cheat code tabs. */
export const GIFTS_KEY = ["commerce", "gifts"] as const;

/**
 * After a purchase refused because the price went up: shows the price the
 * refusal names. A refetch could get the old one from the browser's copy.
 */
export function useShowNewPrice() {
	const queryClient = useQueryClient();
	return (error: unknown, itemId: string) => {
		const price = changedPrice(error);
		if (price !== null) {
			queryClient.setQueryData<GiftShop>(
				GIFTS_KEY,
				(shop) => shop && giftsWithNewPrice(shop, itemId, price)
			);
		}
	};
}

export function useAddToCart() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (vars: { amount?: number; itemId: string }) =>
			api.post<{ name: string; cart: Cart }>("/api/commerce/cart/items", vars),
		onError: (e) => toastError(e),
		onSuccess: (res, { amount = 1 }) => {
			queryClient.setQueryData(CART_KEY, res.cart);
			const many = amount > 1 ? `${amount} × ` : "";
			toast.success(`${many}${res.name} added to your cart`);
		},
	});
}

export { useAttemptKeys } from "@/lib/attempt-keys";

/**
 * What a cart checkout buys: the recipient, every line (item × quantity at
 * its price) and the voucher. Part of the checkout's attempt, so a changed cart never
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
			...(line.item.currency ? [line.item.currency] : []),
		]),
		recipientId,
		...(cart?.voucher ? { voucherId: cart.voucher.id } : {}),
	};
}
