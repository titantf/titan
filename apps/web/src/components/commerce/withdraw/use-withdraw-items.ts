"use client";

import type { WithdrawStock } from "@hype/contracts/item-withdrawals";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { useMe } from "@/hooks/use-me";
import { useStoredValue } from "@/hooks/use-stored-value";
import { api } from "@/lib/api-client";
import { EXCHANGE_ORDERS_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { useAttemptKeys, useInvalidateCommerce } from "../hooks";
import type { ExchangeOrder, OrderHistory } from "../types";
import { toastError } from "../use-api-error";
import { isOpenItemOrder, type Picks, parsePicks, picksKey } from "./model";

const STOCK_KEY = ["commerce", "exchange", "items"] as const;
const ORDER_SCOPE = "withdraw-items";
/** Other players take items too: the list follows them. */
const STOCK_POLL_MS = 30_000;
const ORDER_POLL_MS = 15_000;

/** The items the bot has free, with their prices. */
export function useWithdrawStock() {
	return useQuery({
		queryFn: () => api.get<WithdrawStock>("/api/commerce/exchange/items"),
		queryKey: STOCK_KEY,
		refetchInterval: livePoll(STOCK_POLL_MS),
	});
}

/** The newest orders; asked again while one with items is on its way. */
export function useItemOrders() {
	return useQuery({
		queryFn: () =>
			api.get<OrderHistory>("/api/commerce/exchange/orders", {
				limit: 50,
				view: "all",
			}),
		// Under EXCHANGE_ORDERS_KEY: a new state of an order refreshes it.
		queryKey: [...EXCHANGE_ORDERS_KEY, "items"],
		refetchInterval: livePoll<OrderHistory>((data) =>
			data?.items.some(isOpenItemOrder) ? ORDER_POLL_MS : false
		),
	});
}

/** The player's picked items, kept in the browser until they are ordered. */
export function usePicks(): [Picks, (picks: Picks) => void] {
	const { data: me } = useMe();
	const [stored, setStored] = useStoredValue(picksKey(me?.user.id ?? ""));
	const picks = useMemo(() => parsePicks(stored), [stored]);
	return [
		picks,
		(next) =>
			setStored(Object.keys(next).length > 0 ? JSON.stringify(next) : null),
	];
}

/** Places the order: the items are held and the gems leave in one step. */
export function useWithdrawItems(onDone: () => void) {
	const queryClient = useQueryClient();
	const attempts = useAttemptKeys();
	const invalidate = useInvalidateCommerce();
	return useMutation({
		mutationFn: ({ picks, total }: { picks: Picks; total: number }) => {
			const body = {
				items: Object.entries(picks).map(([key, quantity]) => ({
					key,
					quantity,
				})),
				total,
			};
			return api.post<{ order: ExchangeOrder }>(
				"/api/commerce/exchange/withdraw-items",
				body,
				{ idempotencyKey: attempts.keyFor(ORDER_SCOPE, body) }
			);
		},
		onError: (e) => {
			attempts.settle(ORDER_SCOPE, e);
			toastError(e);
			// Taken items, new prices, a missing requirement: show them as they are.
			queryClient.invalidateQueries({ queryKey: ["commerce", "exchange"] });
		},
		onSuccess: () => {
			attempts.done(ORDER_SCOPE);
			toast.success("Your items are held. Staff check the order next.");
			onDone();
			invalidate();
		},
	});
}
