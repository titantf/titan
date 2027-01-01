"use client";

import type {
	PlaceRouletteBetsInput,
	RouletteView,
} from "@hype/contracts/roulette";
import type { RouletteTable } from "@hype/contracts/roulette-rules";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useInvalidateMe } from "@/hooks/use-me";
import { prefersReducedMotion } from "@/lib/a11y";
import { api, errorMessage, isUnauthorized } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { ROULETTE_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";
import { putView } from "../tables/put-view";
import { alreadyPaid } from "../tables/repeat-bet";
import { useRoundClock } from "../tables/use-round-clock";

/** How long the wheel turns; the same as in roulette.css. */
const SPIN_MS = 5200;

const tableKey = (table: RouletteTable) =>
	[...ROULETTE_KEY, "table", table] as const;

export function useRouletteTable(
	table: RouletteTable,
	initial: RouletteView | null
) {
	const query = useQuery({
		placeholderData: initial?.table === table ? initial : undefined,
		queryFn: () => api.get<RouletteView>("/api/casino/roulette", { table }),
		queryKey: tableKey(table),
		refetchInterval: livePoll(3000),
		retry: false,
	});
	const { data, dataUpdatedAt, refetch } = query;
	const clockOffset = useRoundClock({
		dataUpdatedAt,
		endsAt: data?.round.spinAt ?? null,
		now: data?.now,
		refetch,
	});
	return { clockOffset, query };
}

/** One Idempotency-Key per slip: sending a slip again never pays twice. */
export function usePlaceBets(onPlaced: () => void) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const attempt = useAttemptKey();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: (body: PlaceRouletteBetsInput) =>
			api.post<RouletteView>("/api/casino/roulette/bets", body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			if (alreadyPaid(error)) {
				onPlaced();
			}
			if (isUnauthorized(error)) {
				toastSignedOut();
			} else {
				toast.error(errorMessage(error));
			}
			queryClient.invalidateQueries({ queryKey: ROULETTE_KEY });
			invalidateMe();
		},
		onSuccess: (view) => {
			attempt.reset();
			putView(queryClient, tableKey(view.table), view);
			onPlaced();
			invalidateMe();
		},
	});
}

/** Reduced motion, low performance mode and the quiet look: no turning. */
const staysStill = (): boolean =>
	prefersReducedMotion() || document.documentElement.hasAttribute("data-quiet");

/**
 * The last round whose wheel has stopped on this screen. It follows `newest`,
 * the last round the server ended, once the wheel is done turning.
 */
export function useLanded(newest: number): number {
	const [landed, setLanded] = useState(newest);
	useEffect(() => {
		if (newest === landed) {
			return;
		}
		const timer = setTimeout(
			() => setLanded(newest),
			staysStill() ? 0 : SPIN_MS
		);
		return () => clearTimeout(timer);
	}, [landed, newest]);
	return landed;
}
