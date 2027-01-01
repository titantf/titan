"use client";

import type { SoloNext } from "@hype/contracts/solo";
import type { SoloGame } from "@hype/contracts/solo-rules";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { useInvalidateMe } from "@/hooks/use-me";
import {
	api,
	errorMessage,
	isUnauthorized,
	outcomeUncertain,
} from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { tellHeldCoins } from "@/lib/held-coins";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";
import { putView } from "../tables/put-view";
import { type HeldRound, type SoloRound, withRound } from "./solo-state";

/** What a game shows its player; the same shape for all three. */
export interface SoloView<Round extends SoloRound> {
	last: Round[];
	next: SoloNext | null;
	open: Round | null;
}

/** Everything a game reads; not of @/lib/live: nobody else plays the round. */
export const soloKey = (game: SoloGame) => ["casino", "solo", game] as const;
export const viewKey = (game: SoloGame) => [...soloKey(game), "view"] as const;

const apiPath = (game: SoloGame) => `/api/casino/${game}`;

export const useSoloView = <Round extends SoloRound>(
	game: SoloGame,
	initial: SoloView<Round> | null
) =>
	useQuery({
		placeholderData: initial ?? undefined,
		queryFn: () => api.get<SoloView<Round>>(apiPath(game)),
		queryKey: viewKey(game),
		retry: false,
	});

/** Whether the round with this number has a bet by now. */
export const hasRound = <Round extends SoloRound>(
	view: SoloView<Round>,
	number: number
): boolean =>
	view.open?.number === number ||
	view.last.some((round) => round.number === number);

/** One Idempotency-Key per request: sending it again changes nothing. */
export function useSoloAction<
	Body extends { round: number },
	Round extends SoloRound,
>({
	game,
	onDone,
	onFail,
	path,
	wasDone,
}: {
	game: SoloGame;
	onDone: (view: SoloView<Round>, body: Body) => void;
	onFail?: () => void;
	path: "bets" | "cash-out" | "reveal";
	/** Tells from the view whether this request did its work. */
	wasDone: (view: SoloView<Round>, body: Body) => boolean;
}) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const attempt = useAttemptKey();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: async (body: Body) => {
			try {
				return await api.post<SoloView<Round>>(
					`${apiPath(game)}/${path}`,
					body,
					{ idempotencyKey: attempt.keyFor(body) }
				);
			} catch (error) {
				if (!outcomeUncertain(error)) {
					throw error;
				}
				// The answer got lost, but the round may be played: the player has to
				// see how it ended, not an error.
				const view = await api
					.get<SoloView<Round>>(apiPath(game))
					.catch(() => null);
				if (view && wasDone(view, body)) {
					return view;
				}
				throw error;
			}
		},
		onError: (error) => {
			attempt.settle(error);
			if (isUnauthorized(error)) {
				toastSignedOut();
			} else {
				toast.error(errorMessage(error));
			}
			onFail?.();
			queryClient.invalidateQueries({ queryKey: soloKey(game) });
			invalidateMe();
		},
		onSuccess: (view, body) => {
			attempt.reset();
			// No live hint tells the lists of rounds of this one: they are read
			// again when the player opens them.
			queryClient.invalidateQueries({
				queryKey: soloKey(game),
				refetchType: "none",
			});
			putView(queryClient, viewKey(game), view);
			onDone(view, body);
		},
	});
}

/** A ball or a reel that has not reported by now is taken as stopped. */
const LAND_BY_MS = 8000;
/** Rounds of this visit kept for the result and the balance. */
const KEPT = 20;

/**
 * The rounds of this visit whose result the board still has to show. The
 * server has paid them already: the page tells it, and reads the balance again,
 * when the ball lands, or after a while if the board never says so.
 */
export function useHeldRounds<Round extends SoloRound>() {
	const queryClient = useQueryClient();
	const [held, setHeld] = useState<readonly HeldRound<Round>[]>([]);
	const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

	useEffect(() => tellHeldCoins(held), [held]);
	useEffect(() => {
		const running = timers.current;
		return () => {
			tellHeldCoins([]);
			for (const timer of running.values()) {
				clearTimeout(timer);
			}
			if (running.size > 0) {
				queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
			}
			running.clear();
		};
	}, [queryClient]);

	const land = (number: number) => {
		clearTimeout(timers.current.get(number));
		timers.current.delete(number);
		setHeld((before) =>
			before.map((one) =>
				one.round.number === number ? { ...one, landed: true } : one
			)
		);
		queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
	};
	const hold = (round: Round) => {
		const answeredAt = Date.now();
		setHeld((before) => withRound(before, round, answeredAt).slice(-KEPT));
		timers.current.set(
			round.number,
			setTimeout(() => land(round.number), LAND_BY_MS)
		);
		// A read that is on its way may be from before this bet, and one that just
		// came in may have it already. Only one from now on is sure to have it.
		queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
	};
	return { held, hold, land };
}
