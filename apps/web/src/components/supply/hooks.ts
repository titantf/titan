"use client";

import type {
	SupplyBuyResult,
	SupplyCancelResult,
	SupplyOffer,
	SupplyOrder,
	SupplyOrders,
	SupplyPage,
} from "@hype/contracts/supply";
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
	useAttemptKeys,
	useInvalidateCommerce,
} from "@/components/commerce/hooks";
import { toastError } from "@/components/commerce/use-api-error";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { ApiError, api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { chargeLabel, hoursLabel, orderHours } from "./format";

// Under ["commerce"]: a purchase anywhere in the shop refreshes these too.
export const SUPPLY_KEY = ["commerce", "supply"] as const;
export const SUPPLY_PAGE_KEY = [...SUPPLY_KEY, "page"] as const;
export const SUPPLY_LIMITED_KEY = [...SUPPLY_KEY, "limited"] as const;
export const SUPPLY_ORDERS_KEY = [...SUPPLY_KEY, "orders"] as const;

/** The offers page; refreshed every minute so the stock stays honest. */
export function useSupplyPage(initial?: SupplyPage) {
	return useQuery({
		initialData: initial,
		queryFn: () => api.get<SupplyPage>("/api/commerce/supply"),
		queryKey: SUPPLY_PAGE_KEY,
		refetchInterval: livePoll(60_000),
		retry: false,
	});
}

/** Limited offers on sale now (the Marketplace shelf). */
export function useLimitedOffers(initial?: SupplyPage) {
	return useQuery({
		initialData: initial,
		queryFn: () => api.get<SupplyPage>("/api/commerce/supply", { limited: 1 }),
		queryKey: SUPPLY_LIMITED_KEY,
		refetchInterval: livePoll(60_000),
		retry: false,
	});
}

/** The buyer's orders, newest first, `limit` per page. */
export function useSupplyOrders(limit: number, enabled = true) {
	return useInfiniteQuery({
		enabled,
		getNextPageParam: (last: SupplyOrders) => last.nextCursor,
		initialPageParam: null as string | null,
		queryFn: ({ pageParam }) =>
			api.get<SupplyOrders>("/api/commerce/supply/orders", {
				cursor: pageParam,
				limit,
			}),
		queryKey: [...SUPPLY_ORDERS_KEY, limit],
		refetchInterval: livePoll(60_000),
		retry: false,
	});
}

/**
 * The server's clock, ticking. The first render returns exactly `serverNow`
 * (the same on the server and in the browser, so nothing mismatches on
 * hydration); afterwards it advances with the browser's clock, corrected by
 * the difference to the server's.
 */
export function useServerNow(serverNow: string, tickMs = 1000): number {
	// 0 for an unreadable date: NaN would never equal itself below.
	const base = Date.parse(serverNow) || 0;
	const [clock, setClock] = useState({ base, now: base });
	if (clock.base !== base) {
		setClock({ base, now: base });
	}
	useEffect(() => {
		const offset = base - Date.now();
		const id = setInterval(
			() => setClock({ base, now: Date.now() + offset }),
			tickMs
		);
		return () => clearInterval(id);
	}, [base, tickMs]);
	return clock.base === base ? clock.now : base;
}

export interface BuyInput {
	offer: SupplyOffer;
	/** Keep a gift off the drops feed (#1061). */
	offFeed?: boolean;
	recipient: { id: string; name: string } | null;
}

/**
 * Order an offer. One Idempotency-Key per offer, price and recipient. A
 * refusal (409: sold out, limit reached, ended, a changed price) is not
 * toasted: the confirmation shows the server's reason (`error`) itself.
 */
export function useBuyOffer(onDone: (order: SupplyOrder) => void) {
	const attempts = useAttemptKeys();
	const invalidate = useInvalidateCommerce();
	const scope = (input: BuyInput) => `supply:${input.offer.id}`;
	return useMutation({
		meta: { refreshed: true },
		mutationFn: (input: BuyInput) => {
			const body = {
				currency: input.offer.currency,
				...(input.offFeed ? { offFeed: true } : {}),
				price: input.offer.price,
				recipientId: input.recipient?.id ?? null,
			};
			return api.post<SupplyBuyResult>(
				`/api/commerce/supply/offers/${input.offer.id}/buy`,
				body,
				{ idempotencyKey: attempts.keyFor(scope(input), body) }
			);
		},
		onError: async (error, input) => {
			attempts.settle(scope(input), error);
			if (!(error instanceof ApiError && error.status === 409)) {
				toastError(error);
			}
			// Sold out, ended, a changed price: show what is true now.
			await invalidate();
		},
		onSuccess: async ({ order }, input) => {
			attempts.done(scope(input));
			const paid = chargeLabel(order.currency, order.price);
			const who = input.recipient ? ` for ${input.recipient.name}` : "";
			toast.success(
				`Paid ${paid}. ${order.title}${who} arrives in ${hoursLabel(orderHours(input.offer.deliveryHours))}.`,
				{
					icon: order.currency === "credits" ? creditsToastIcon : undefined,
				}
			);
			onDone(order);
			await invalidate();
		},
	});
}

/** Cancel a queued order: the full price comes back. */
export function useCancelOrder() {
	const attempts = useAttemptKeys();
	const invalidate = useInvalidateCommerce();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: (order: SupplyOrder) =>
			api.post<SupplyCancelResult>(
				`/api/commerce/supply/orders/${order.id}/cancel`,
				{},
				{ idempotencyKey: attempts.keyFor(`supply-cancel:${order.id}`) }
			),
		onError: async (error, order) => {
			attempts.settle(`supply-cancel:${order.id}`, error);
			toastError(error);
			await invalidate();
		},
		onSuccess: async (res, order) => {
			attempts.done(`supply-cancel:${order.id}`);
			toast.success(
				res.refunded > 0
					? `Order cancelled. ${chargeLabel(res.order.currency, res.refunded)} went back to your balance.`
					: "This order was already cancelled.",
				{
					icon:
						res.refunded > 0 && res.order.currency === "credits"
							? creditsToastIcon
							: undefined,
				}
			);
			await invalidate();
		},
	});
}
