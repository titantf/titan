"use client";

import {
	isLive,
	type TradeState,
	type ViewerAction,
} from "@hype/contracts/live-trade-rules";
import type { LiveTrade } from "@hype/contracts/live-trades";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import {
	errorMessage,
	MARKET_KEY,
} from "@/components/market/use-market-action";
import { useInvalidateMe } from "@/hooks/use-me";
import {
	api,
	attemptFinished,
	isUnauthorized,
	newIdempotencyKey,
} from "@/lib/api-client";
import { useAttemptKeys } from "@/lib/attempt-keys";
import { liveTradeKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";
import { LIVE_TRADES_API } from "./paths";
import { useBeat } from "./use-beat";

type Press =
	| { body: { text: string }; key: string; to: "messages" }
	| { body: ViewerAction & { version?: number }; to: "actions" };

const isOpen = (trade: TradeState) =>
	isLive(trade) || trade.phase === "invited";

/** Ready and Confirm count for the table as the viewer saw it. */
const withVersion = (action: ViewerAction, version: number) =>
	action.type === "ready" || action.type === "confirm"
		? { ...action, version }
		: action;

/**
 * One table, kept fresh: a live hint tells of every change, the reports of
 * this page (use-beat.ts) notice a missed one, and each press is answered with
 * the new table. An older answer never replaces a newer one.
 */
export function useLiveTrade(first: LiveTrade) {
	const { id } = first;
	const client = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const attempts = useAttemptKeys();
	/** Chat lines without an answer, with the key that sends them again. */
	const unanswered = useRef(new Map<string, string>());
	const path = `${LIVE_TRADES_API}/${id}`;

	const newest = (next: LiveTrade): LiveTrade => {
		const shown = client.getQueryData<LiveTrade>(liveTradeKey(id));
		return shown && shown.rev > next.rev ? shown : next;
	};
	const { data: table = first } = useQuery({
		initialData: first,
		queryFn: async () => newest(await api.get<LiveTrade>(path)),
		queryKey: liveTradeKey(id),
		refetchInterval: livePoll<LiveTrade>((data) =>
			data && isOpen(data.trade) ? 2000 : false
		),
		retry: false,
	});

	const { mutate, mutateAsync } = useMutation({
		meta: { refreshed: true },
		mutationFn: (press: Press) =>
			api.post<LiveTrade>(`${path}/${press.to}`, press.body, {
				idempotencyKey:
					press.to === "messages"
						? press.key
						: attempts.keyFor(JSON.stringify(press.body)),
			}),
		onError: (error, { body }) => {
			attempts.settle(JSON.stringify(body), error);
			if (isUnauthorized(error)) {
				toastSignedOut();
			} else {
				toast.error(errorMessage(error));
			}
			client.invalidateQueries({ queryKey: liveTradeKey(id) });
		},
		onSuccess: (next, { body }) => {
			attempts.done(JSON.stringify(body));
			client.setQueryData(liveTradeKey(id), newest(next));
		},
	});

	const { trade } = table;
	const onRev = useCallback(
		(rev: number) => {
			const shown = client.getQueryData<LiveTrade>(liveTradeKey(id));
			if (shown && shown.rev < rev) {
				client.invalidateQueries({ queryKey: liveTradeKey(id) });
			}
		},
		[client, id]
	);
	useBeat(id, isOpen(trade), onRev);

	const { phase } = trade;
	const completed = phase === "completed";
	const wasOpen = isOpen(first.trade);
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, when the trade goes through
	useEffect(() => {
		if (completed && wasOpen) {
			invalidateMe();
			client.invalidateQueries({ queryKey: MARKET_KEY });
			client.invalidateQueries({ queryKey: ["inventory"] });
		}
	}, [completed, wasOpen]);

	return {
		onAction: (action: ViewerAction) =>
			mutate({ body: withVersion(action, trade.version), to: "actions" }),
		/** Rejects when the line did not go through (the toast says why). */
		onSend: async (text: string) => {
			// Each line has its own key, so saying the same twice shows twice.
			const key = unanswered.current.get(text) ?? newIdempotencyKey();
			unanswered.current.delete(text);
			try {
				await mutateAsync({ body: { text }, key, to: "messages" });
			} catch (error) {
				if (!attemptFinished(error)) {
					unanswered.current.set(text, key);
				}
				throw error;
			}
		},
		table,
	};
}
