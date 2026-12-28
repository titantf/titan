"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { MAX_BUY_AMOUNT } from "@hype/contracts/commerce";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useKeptChoices } from "@/hooks/use-kept-choices";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { useAddToCart, useAttemptKeys, useInvalidateCommerce } from "./hooks";
import { changedCurrency, changedPrice, withNewPrice } from "./price-changed";
import {
	purchaseDone,
	purchaseFailed,
	purchaseKey,
	type SentPurchase,
} from "./sent-purchase";
import type { PurchaseResult, ShopItemDetail } from "./types";
import { toastBuyError } from "./use-api-error";

/** Says that an item was bought, where no card turns over for it. */
export function toastBought(res: PurchaseResult) {
	const [bought] = res.items;
	const count = res.items.length;
	toast.success(
		`Purchased ${count > 1 ? `${count} × ` : ""}${bought?.quality ?? ""} ${plainText(bought?.name ?? "item")}`,
		{
			description:
				count > 1
					? "They are now in your inventory."
					: "It is now in your inventory.",
		}
	);
}

/**
 * One shop item and buying it, for every place that shows its card: the
 * shop's window (item-dialog.tsx) and a picker's own (item-view.tsx).
 * `onBought` runs once the purchase went through, with the item as it was
 * when Buy was pressed, and whether the window still shows it.
 * The amount is only a number on the page until Buy sends it, once (#1823).
 */
export function useItemPurchase(
	itemId: string | null,
	onBought: (
		res: PurchaseResult,
		item: ShopItemDetail | undefined,
		shown: boolean
	) => void,
	/** How many are picked at first. */
	start = 1
) {
	// Tied to the item: another one starts from `start` again.
	const [picked, setPicked] = useState<{
		amount: number;
		itemId: string | null;
	} | null>(null);
	const amount = picked && picked.itemId === itemId ? picked.amount : start;
	const { data: me } = useMe();
	const queryClient = useQueryClient();
	const attempts = useAttemptKeys();
	const invalidate = useInvalidateCommerce();
	const addToCart = useAddToCart();
	const {
		data: item,
		isError,
		isPending,
		refetch,
	} = useQuery({
		enabled: Boolean(itemId),
		queryFn: () =>
			api.get<ShopItemDetail>(`/api/commerce/shop/items/${itemId}`),
		queryKey: ["commerce", "item", itemId],
	});
	const currency = item?.currency ?? "credits";
	// Back from getting credits or gems: the same amount again (#2057).
	useKeptChoices<{ amount: number }>(
		item ? `item:${item.id}` : null,
		true,
		(kept) =>
			setPicked({
				amount: Math.min(MAX_BUY_AMOUNT, Math.max(1, kept.amount ?? 1)),
				itemId,
			})
	);
	const buy = useMutation({
		mutationFn: (sent: SentPurchase) =>
			api.post<PurchaseResult>(
				"/api/commerce/shop/buy",
				// The card may be open by legacy id (a site look's link).
				{
					amount: sent.amount,
					currency: sent.currency,
					expectedPrice: sent.item?.salePrice,
					itemId: sent.item?.id ?? sent.itemId,
				},
				{ idempotencyKey: purchaseKey(attempts, sent) }
			),
		onError: (e, sent) => {
			// A final answer (IDEMPOTENT_REPLAY_UNAVAILABLE, INSUFFICIENT_FUNDS…)
			// retires the key: the next "Buy now" of this item is a new
			// purchase, not a replay that fails until the page reloads.
			// Balances are refetched by the global MutationCache handler.
			const settled = purchaseFailed(attempts, sent, e);
			const price = changedPrice(e);
			if (price !== null) {
				// Show the price of the refusal itself: a refetch could still
				// get the old one from the browser's 30 s copy.
				queryClient.setQueryData<ShopItemDetail>(
					["commerce", "item", sent.itemId],
					(old) => old && withNewPrice(old, price, changedCurrency(e))
				);
			} else if (settled) {
				// Sold out or no longer sold: ask the server itself, the browser's
				// copy still has the item for sale (#2222).
				queryClient
					.fetchQuery({
						queryFn: () =>
							api.get<ShopItemDetail>(
								`/api/commerce/shop/items/${sent.itemId}`,
								undefined,
								{ cache: "reload" }
							),
						queryKey: ["commerce", "item", sent.itemId],
						staleTime: 0,
					})
					.catch(() => undefined)
					.then(() => invalidate())
					.catch(() => undefined);
			}
			toastBuyError(e);
		},
		onSuccess: (res, sent) => {
			purchaseDone(attempts, sent);
			// The window may be closed by now, or show another item.
			const shown = sent.itemId === itemId;
			if (shown) {
				setPicked(null);
			}
			onBought(res, sent.item, shown);
			invalidate();
		},
	});
	return {
		addPending: addToCart.isPending,
		amount,
		/** What the player has in the item's currency. */
		balance: me?.balances[currency] ?? 0,
		buyPending: buy.isPending,
		isError,
		isPending,
		item,
		onAdd: () => {
			if (item) {
				addToCart.mutate({ amount, itemId: item.id });
			}
		},
		onBuy: () => buy.mutate({ amount, currency, item, itemId }),
		refetch,
		setAmount: (next: number) => setPicked({ amount: next, itemId }),
		signedIn: Boolean(me),
	};
}

export type ItemPurchase = ReturnType<typeof useItemPurchase>;
