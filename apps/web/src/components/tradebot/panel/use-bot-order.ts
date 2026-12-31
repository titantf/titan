"use client";

import type { BotOrderRequest } from "@hype/contracts/bot-exchange";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { useInvalidateMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { KEY_ORDER_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { serverAhead } from "@/lib/server-clock";
import { toast } from "@/lib/toast";

import type { KeyOrder } from "../types";
import { orderGets, orderPollInterval } from "./view";

interface Current {
	order: KeyOrder | null;
}

const errorMessage = (error: unknown) =>
	error instanceof ApiError ? error.message : "Something went wrong";

/**
 * The player's current trade bot order: followed live while it moves, started
 * and cancelled here. `dismiss` hides a finished order so a new trade can be
 * picked.
 */
export function useBotOrder() {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const attempt = useAttemptKey();
	const offerAttempt = useAttemptKey();
	const selfAttempt = useAttemptKey();
	const [dismissed, setDismissed] = useState<string | null>(null);

	const current = useQuery({
		queryFn: () => api.get<Current>("/api/tradebot/orders/current"),
		queryKey: KEY_ORDER_KEY,
		// Live hint `key-order`; polls only while the live stream is down, and
		// stops once the order is closed.
		refetchInterval: livePoll<Current>((data) =>
			orderPollInterval(data?.order ?? null, Date.now() + serverAhead())
		),
		refetchIntervalInBackground: false,
	});
	const order = current.data?.order ?? null;

	// Paid out: refresh balances, Titan+ and histories everywhere.
	const lastStatus = useRef<string | null>(null);
	useEffect(() => {
		const before = lastStatus.current;
		lastStatus.current = order?.status ?? null;
		if (order?.status !== "fulfilled" || !before || before === "fulfilled") {
			return;
		}
		toast.success(`${orderGets(order)} added to your account. Thank you!`);
		queryClient.invalidateQueries({ queryKey: ["commerce"] });
		invalidateMe();
	}, [order, queryClient, invalidateMe]);

	// An offer that left or is gone took or freed a place: ask again whether the
	// bot can send one, not only at the next poll.
	const offerState = current.data
		? `${order?.id}:${order?.botOffer?.state}`
		: null;
	const lastOffer = useRef<string | null>(null);
	useEffect(() => {
		const before = lastOffer.current;
		lastOffer.current = offerState;
		if (before && offerState && before !== offerState) {
			queryClient.invalidateQueries({ queryKey: ["tradebot", "config"] });
		}
	}, [offerState, queryClient]);

	const create = useMutation({
		mutationFn: (request: BotOrderRequest) =>
			api.post<{ created: boolean; order: KeyOrder }>(
				"/api/tradebot/orders",
				request,
				{ idempotencyKey: attempt.keyFor(request) }
			),
		onError: (error) => {
			attempt.settle(error);
			if (error instanceof ApiError && error.code === "ORDER_OPEN") {
				current.refetch();
			}
			// Paused since the page was opened: show it on the page too.
			if (error instanceof ApiError && error.code === "BOT_ORDERS_PAUSED") {
				queryClient.invalidateQueries({ queryKey: ["tradebot", "config"] });
			}
			toast.error(errorMessage(error));
		},
		onSuccess: (res) => {
			attempt.reset();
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
		},
	});

	/** Ask the bot for its trade offer; asking twice never makes two. */
	const askOffer = useMutation({
		mutationFn: (id: string) =>
			api.post<{ order: KeyOrder }>(
				`/api/tradebot/orders/${id}/offer`,
				undefined,
				{ idempotencyKey: offerAttempt.keyFor(id) }
			),
		onError: (error) => {
			offerAttempt.settle(error);
			toast.error(errorMessage(error));
			current.refetch();
		},
		onSuccess: (res) => {
			offerAttempt.reset();
			// Switched back to the bot: a later "myself" is a new request.
			selfAttempt.reset();
			queryClient.setQueryData(KEY_ORDER_KEY, { order: res.order });
		},
	});

	/** The same order, paid with the code: the bot takes its offer back. */
	const sendMyself = useMutation({
		mutationFn: (id: string) =>
			api.post<{ order: KeyOrder }>(
				`/api/tradebot/orders/${id}/self`,
				undefined,
				{ idempotencyKey: selfAttempt.keyFor(id) }
			),
		onError: (error) => {
			selfAttempt.settle(error);
			toast.error(errorMessage(error));
			current.refetch();
		},
		onSuccess: (res) => {
			selfAttempt.reset();
			offerAttempt.reset();
			queryClient.setQueryData(KEY_ORDER_KEY, { order: res.order });
		},
	});

	return {
		askOffer,
		cancel,
		create,
		dismiss: setDismissed,
		error: current.data ? null : current.error,
		isPending: current.isPending,
		/** The order to show; null when there is none or it was dismissed. */
		order: order && order.id !== dismissed ? order : null,
		refetch: current.refetch,
		sendMyself,
	};
}
