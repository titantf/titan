"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useInvalidateMe } from "@/hooks/use-me";
import { ApiError, api, newIdempotencyKey } from "@/lib/api-client";
import { KEY_ORDER_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import type { KeyOrder } from "../types";
import { orderPollInterval } from "./view";

function errorMessage(error: unknown): string {
	return error instanceof ApiError ? error.message : "Something went wrong";
}

/**
 * The player's current key order: polled while it moves, created and
 * cancelled here. `dismissed` hides a finished (or cancelled) order card so
 * the plan picker shows again.
 */
export function useKeyOrder() {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const [dismissed, setDismissed] = useState<string | null>(null);
	const idempotency = useRef(newIdempotencyKey());

	const current = useQuery({
		queryFn: () =>
			api.get<{ order: KeyOrder | null }>("/api/tradebot/orders/current"),
		queryKey: KEY_ORDER_KEY,
		// Live hint `key-order`; polls only while the live stream is down, and
		// stops once the order is closed.
		refetchInterval: livePoll<{ order: KeyOrder | null }>((data) =>
			orderPollInterval(data?.order ?? null, Date.now())
		),
		refetchIntervalInBackground: false,
	});
	const order = current.data?.order ?? null;

	// Titan+ granted: refresh status and balances everywhere.
	const lastStatus = useRef<string | null>(null);
	useEffect(() => {
		if (order?.status === "fulfilled" && lastStatus.current !== "fulfilled") {
			if (lastStatus.current) {
				toast.success("Titan Plus activated, thank you!");
			}
			queryClient.invalidateQueries({ queryKey: ["commerce"] });
			invalidateMe();
		}
		lastStatus.current = order?.status ?? null;
	}, [order?.status, queryClient, invalidateMe]);

	const create = useMutation({
		mutationFn: (months: number) =>
			api.post<{ created: boolean; order: KeyOrder }>(
				"/api/tradebot/orders",
				{ months },
				// One key per attempt (a UUID, like every other mutation): a
				// retry of the same click replays the stored order.
				{ idempotencyKey: idempotency.current }
			),
		onError: (error) => {
			if (error instanceof ApiError && error.code === "ORDER_OPEN") {
				current.refetch();
			}
			toast.error(errorMessage(error));
		},
		onSuccess: (res) => {
			idempotency.current = newIdempotencyKey();
			setDismissed(null);
			queryClient.setQueryData(KEY_ORDER_KEY, { order: res.order });
		},
	});

	const cancel = useMutation({
		mutationFn: (id: string) =>
			api.post<{ order: KeyOrder }>(`/api/tradebot/orders/${id}/cancel`),
		onError: (error) => {
			toast.error(errorMessage(error));
			current.refetch();
		},
		onSuccess: (res) => {
			queryClient.setQueryData(KEY_ORDER_KEY, { order: res.order });
			setDismissed(res.order.id);
		},
	});

	return {
		cancel,
		create,
		dismiss: setDismissed,
		isPending: current.isPending,
		/** The order to show; null when there is none or it was dismissed. */
		visible: order && order.id !== dismissed ? order : null,
	};
}
