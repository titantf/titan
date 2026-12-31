"use client";

import type {
	CrashCashOutInput,
	CrashView,
	PlaceCrashBetInput,
} from "@hype/contracts/crash";
import type { CrashTable } from "@hype/contracts/crash-rules";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { useLook } from "@/hooks/use-look";
import { useInvalidateMe } from "@/hooks/use-me";
import { usePrefersReducedMotion } from "@/hooks/use-seasonal-theme";
import { prefersReducedMotion } from "@/lib/a11y";
import { api, errorMessage, isUnauthorized } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { CRASH_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";
import { putView } from "../tables/put-view";
import { useRoundClock } from "../tables/use-round-clock";

const tableKey = (table: CrashTable) => [...CRASH_KEY, "table", table] as const;

export function useCrashTable(table: CrashTable, initial: CrashView | null) {
	const query = useQuery({
		placeholderData: initial?.table === table ? initial : undefined,
		queryFn: () => api.get<CrashView>("/api/casino/crash", { table }),
		queryKey: tableKey(table),
		refetchInterval: livePoll(3000),
		retry: false,
	});
	const { data, dataUpdatedAt, refetch } = query;
	// Nobody is told when the round ends: from the takeoff on this asks again
	// and again until the next round is there. A live hint is mostly faster.
	const clockOffset = useRoundClock({
		dataUpdatedAt,
		endsAt: data?.round.startsAt ?? null,
		now: data?.now,
		refetch,
	});
	return { clockOffset, query };
}

/** One Idempotency-Key per request: sending it again changes nothing. */
function useCrashAction<Body>(path: string, onDone: (view: CrashView) => void) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const attempt = useAttemptKey();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: (body: Body) =>
			api.post<CrashView>(path, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			if (isUnauthorized(error)) {
				toastSignedOut();
			} else {
				toast.error(errorMessage(error));
			}
			queryClient.invalidateQueries({ queryKey: CRASH_KEY });
			invalidateMe();
		},
		onSuccess: (view) => {
			attempt.reset();
			putView(queryClient, tableKey(view.table), view);
			onDone(view);
			invalidateMe();
		},
	});
}

export const usePlaceBet = (onDone: (view: CrashView) => void) =>
	useCrashAction<PlaceCrashBetInput>("/api/casino/crash/bets", onDone);

/** The request names the round only: the server's clock says the multiplier. */
export const useCashOut = (onDone: (view: CrashView) => void) =>
	useCrashAction<CrashCashOutInput>("/api/casino/crash/cash-out", onDone);

/** Reduced motion, low performance mode and the quiet look: nothing moves. */
const staysStill = (): boolean =>
	prefersReducedMotion() || document.documentElement.hasAttribute("data-quiet");

/** The same for a component, live; true until it is known. */
export function useStaysStill(): boolean {
	const reduced = usePrefersReducedMotion();
	const { look } = useLook();
	return reduced || look.quiet;
}

/** Calls `tick` before each frame the browser draws; returns how to stop. */
function everyFrame(tick: () => void): () => void {
	let frame = 0;
	const next = () => {
		tick();
		frame = requestAnimationFrame(next);
	};
	frame = requestAnimationFrame(next);
	return () => cancelAnimationFrame(frame);
}

/**
 * Milliseconds since the takeoff while the round is `flying`, else 0. Only for
 * the screen: it may run on for a moment after the crash. `smooth` is for a
 * drawing: every frame, unless the viewer wants it still.
 */
export function useFlight(
	startsAt: string | null,
	clockOffset: number,
	flying: boolean,
	smooth = false
): number {
	const [flown, setFlown] = useState({ ms: 0, of: startsAt });
	useEffect(() => {
		if (!flying || startsAt === null) {
			return;
		}
		const from = Date.parse(startsAt) - clockOffset;
		const tick = () =>
			setFlown({ ms: Math.max(0, Date.now() - from), of: startsAt });
		tick();
		const still = staysStill();
		if (smooth && !still) {
			return everyFrame(tick);
		}
		const timer = setInterval(tick, still ? 250 : 50);
		return () => clearInterval(timer);
	}, [clockOffset, flying, smooth, startsAt]);
	// Never the time of the round before.
	return flying && flown.of === startsAt ? flown.ms : 0;
}

/** A tap meant for "Cash out" must not bet on the round that just opened. */
const HOLD_MS = 1200;

/** True for a moment after a new round came in. */
export function useJustOpened(round: number): boolean {
	const [seen, setSeen] = useState(round);
	useEffect(() => {
		const timer = setTimeout(() => setSeen(round), HOLD_MS);
		return () => clearTimeout(timer);
	}, [round]);
	return seen !== round;
}
