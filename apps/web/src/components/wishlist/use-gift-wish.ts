"use client";

// Paying for a gift off somebody's wishlist (#4987). It lives outside the
// window: closed and opened again, the same press keeps its key, so it can
// never pay twice.
import type { ShopCurrency } from "@hype/contracts/shop-currency";
import type { WishGiftBody } from "@hype/contracts/wishlist";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { useInvalidateCommerce } from "@/components/commerce/hooks";
import {
	changedCurrency,
	changedPrice,
} from "@/components/commerce/price-changed";
import type { PurchaseResult } from "@/components/commerce/types";
import { toastError } from "@/components/commerce/use-api-error";
import { ApiError, api } from "@/lib/api-client";
import { useAttemptKeys } from "@/lib/attempt-keys";

import type { WishOption, WishPlayer } from "./wish-list";

export interface WishPrice {
	amount: number;
	currency: ShopCurrency;
}

/** The gift as it was pressed, whatever the window shows by now. */
interface SentWish {
	/** The coins fly from here. */
	button: HTMLElement;
	offFeed: boolean;
	price: WishPrice;
	wish: WishOption;
}

const scopeOf = ({ offFeed, price, wish }: SentWish, player: WishPlayer) =>
	[player.id, wish.item.id, price.amount, price.currency, offFeed].join(":");

export function useGiftWish({
	onGone,
	onSent,
	player,
}: {
	/** Somebody was faster: nothing was charged. */
	onGone: (wish: WishOption) => void;
	onSent: (result: PurchaseResult, sent: SentWish) => void;
	player: WishPlayer;
}) {
	const attempts = useAttemptKeys();
	const invalidate = useInvalidateCommerce();
	// The price a refusal named, until the list on the page has it too.
	const [named, setNamed] = useState<
		(WishPrice & { itemId: string; listed?: number }) | null
	>(null);
	const send = useMutation({
		meta: { refreshed: true },
		mutationFn: (sent: SentWish) => {
			const body: WishGiftBody = {
				currency: sent.price.currency,
				expectedPrice: sent.price.amount,
				itemId: sent.wish.item.id,
				offFeed: sent.offFeed,
			};
			return api.post<PurchaseResult>(
				`/api/commerce/wishlist/players/${player.steamId}/gifts`,
				body,
				{ idempotencyKey: attempts.keyFor(scopeOf(sent, player)) }
			);
		},
		onError: (error, sent) => {
			attempts.settle(scopeOf(sent, player), error);
			const amount = changedPrice(error);
			if (amount !== null) {
				setNamed({
					amount,
					currency: changedCurrency(error),
					itemId: sent.wish.item.id,
					listed: sent.wish.shop?.salePrice,
				});
			}
			if (error instanceof ApiError && error.code === "WISH_GONE") {
				onGone(sent.wish);
			} else {
				toastError(error);
			}
		},
		onSettled: invalidate,
		onSuccess: (result, sent) => {
			attempts.done(scopeOf(sent, player));
			onSent(result, sent);
		},
	});
	/** What the shop asks for it, as far as this page knows. */
	const priceOf = ({ item, shop }: WishOption): WishPrice | null => {
		if (named?.itemId === item.id && named.listed === shop?.salePrice) {
			return named;
		}
		return shop && { amount: shop.salePrice, currency: shop.currency };
	};
	return { busy: send.isPending, priceOf, send: send.mutate };
}
