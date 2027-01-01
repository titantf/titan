"use client";

import type {
	BlackjackMoveInput,
	BlackjackView,
	PlaceBlackjackBetInput,
} from "@hype/contracts/blackjack";
import type { BlackjackTable } from "@hype/contracts/blackjack-rules";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { useInvalidateMe } from "@/hooks/use-me";
import { announce } from "@/lib/a11y";
import { api, errorMessage, isUnauthorized } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { BLACKJACK_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { playSfx } from "@/lib/sfx";
import { toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";
import { putView } from "../tables/put-view";
import { alreadyPaid } from "../tables/repeat-bet";
import { useRoundClock } from "../tables/use-round-clock";
import { askedOf, newerView } from "./table-state";
import { tableNews } from "./words";

/** How long the last cards stay when somebody bets on the next round. */
const HOLD_MS = 6000;

const tableKey = (table: BlackjackTable) =>
	[...BLACKJACK_KEY, "table", table] as const;

export function useBlackjackTable(
	table: BlackjackTable,
	initial: BlackjackView | null
) {
	const query = useQuery({
		placeholderData: initial?.table === table ? initial : undefined,
		queryFn: () => api.get<BlackjackView>("/api/casino/blackjack", { table }),
		queryKey: tableKey(table),
		refetchInterval: livePoll(3000),
		retry: false,
		structuralSharing: newerView,
	});
	const { data, dataUpdatedAt, refetch } = query;
	const clockOffset = useRoundClock({
		dataUpdatedAt,
		endsAt: data?.round.endsAt ?? null,
		now: data?.now,
		refetch,
	});
	return { clockOffset, query };
}

/** One Idempotency-Key per request body: sending it again never pays twice. */
function useTablePost<Body>(path: string, onDone: () => void) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const attempt = useAttemptKey();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: (body: Body) =>
			api.post<BlackjackView>(path, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			if (alreadyPaid(error)) {
				onDone();
			}
			if (isUnauthorized(error)) {
				toastSignedOut();
			} else {
				toast.error(errorMessage(error));
			}
			queryClient.invalidateQueries({ queryKey: BLACKJACK_KEY });
			invalidateMe();
		},
		onSuccess: (view) => {
			attempt.reset();
			putView(queryClient, tableKey(view.table), view);
			onDone();
			invalidateMe();
		},
	});
}

export const usePlaceBet = (onDone: () => void) =>
	useTablePost<PlaceBlackjackBetInput>("/api/casino/blackjack/bets", onDone);

export const useMakeMove = (onDone: () => void) =>
	useTablePost<BlackjackMoveInput>("/api/casino/blackjack/moves", onDone);

/** True for a moment after round `newest` ended, never on the first view. */
export function useHeldRound(newest: number): boolean {
	const [seen, setSeen] = useState(newest);
	useEffect(() => {
		if (newest === seen) {
			return;
		}
		const timer = setTimeout(() => setSeen(newest), HOLD_MS);
		return () => clearTimeout(timer);
	}, [newest, seen]);
	return newest !== seen;
}

/** Says and plays what changed at the table, never the first view. */
export function useTableNews(view: BlackjackView): void {
	const told = useRef(view);
	useEffect(() => {
		const before = told.current;
		told.current = view;
		const news = tableNews(before, view);
		if (!news) {
			return;
		}
		announce(news);
		if (view.last?.number !== before.last?.number) {
			const seat =
				view.mineLast === null ? undefined : view.last?.seats[view.mineLast];
			playSfx(seat && seat.payout > seat.coins ? "reveal" : "tick");
		} else if (askedOf(view) !== "wait") {
			playSfx("tick");
		}
	}, [view]);
}
