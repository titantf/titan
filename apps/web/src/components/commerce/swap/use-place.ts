"use client";

// The orders the swap card places itself (#1734): gems into credits, and keys
// or metal by card. A retry keeps its key, so nothing is ever charged twice.
// Steam trades are placed by use-bot-order and metal-desk.

import { useMutation, useQueryClient } from "@tanstack/react-query";

import {
	isAdultGateClosed,
	withAdultCheck,
} from "@/components/age/adult-check";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { CONTRACTS_HUB_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

import { useAttemptKeys, useInvalidateCommerce } from "../hooks";
import { leaveForPayment } from "../leave-for-payment";
import type { ExchangeOrder } from "../types";
import { toastError } from "../use-api-error";

/** Gems into credits, at once. `onDone` gets the credits they became. */
export function useConvert(
	onDone: (order: ExchangeOrder, creditsCents: number) => void
) {
	const attempts = useAttemptKeys();
	const invalidate = useInvalidateCommerce();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (gems: number) =>
			api.post<{ creditsCents: number; order: ExchangeOrder }>(
				"/api/commerce/exchange/sell",
				{ gems },
				{ idempotencyKey: attempts.keyFor(`sell:${gems}`) }
			),
		onError: (e, gems) => {
			attempts.settle(`sell:${gems}`, e);
			toastError(e);
		},
		onSuccess: (res, gems) => {
			attempts.done(`sell:${gems}`);
			toast.success(
				`Converted into ${formatCredits(res.creditsCents, { unit: true })}`,
				{
					description: "Reconnect to your current server for changes to apply.",
					icon: creditsToastIcon,
				}
			);
			invalidate();
			// These pages read the balance with their own numbers, and the player
			// may be on the way back to one of them (#2057).
			queryClient.invalidateQueries({ queryKey: CONTRACTS_HUB_KEY });
			queryClient.invalidateQueries({ queryKey: ["hire"] });
			onDone(res.order, res.creditsCents);
		},
	});
}

interface CardOrder {
	quantity: number;
	type: "key" | "refined";
}

/** TF2 keys or metal by card: on to the checkout, which is 18+. */
export function useCardCheckout() {
	const attempts = useAttemptKeys();
	const scope = ({ quantity, type }: CardOrder) => `tf2:${type}:${quantity}`;
	return useMutation({
		mutationFn: (order: CardOrder) =>
			withAdultCheck(() =>
				api.post<{ url: string }>("/api/commerce/exchange/tf2", order, {
					idempotencyKey: attempts.keyFor(scope(order)),
				})
			),
		onError: (e, order) => {
			if (isAdultGateClosed(e)) {
				return;
			}
			attempts.settle(scope(order), e);
			toastError(e);
		},
		onSuccess: (res, order) => {
			leaveForPayment(res.url, () => attempts.done(scope(order)));
		},
	});
}
