"use client";

import type {
	BingoRound,
	BingoSeat,
	BingoView,
	BuyBingoCardsInput,
} from "@hype/contracts/bingo";
import {
	BINGO_FREE_CARDS,
	bingoCost,
	bingoLetter,
} from "@hype/contracts/bingo-rules";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useInvalidateMe } from "@/hooks/use-me";
import { announce } from "@/lib/a11y";
import { api, errorMessage, isUnauthorized } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { BINGO_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { playSfx } from "@/lib/sfx";
import { toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";
import { putView } from "../tables/put-view";
import { useRoundClock } from "../tables/use-round-clock";

const DRAW_KEY = [...BINGO_KEY, "draw"] as const;

/** The draw. While it runs the page asks again when the next number is due. */
export function useBingo(initial: BingoView | null) {
	const query = useQuery({
		// Not `placeholderData`: that is gone again when the first read here fails.
		initialData: initial ?? undefined,
		initialDataUpdatedAt: 0,
		queryFn: () => api.get<BingoView>("/api/casino/bingo"),
		queryKey: DRAW_KEY,
		refetchInterval: livePoll(10_000),
		retry: false,
	});
	const { data, dataUpdatedAt, refetch } = query;
	const clockOffset = useRoundClock({
		dataUpdatedAt,
		endsAt: data?.round.nextAt ?? null,
		now: data?.now,
		refetch,
	});
	return { clockOffset, query };
}

/** One Idempotency-Key per order: sending it again never pays twice. */
export function useBuyCards(onBought: () => void) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const attempt = useAttemptKey();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: (body: BuyBingoCardsInput) =>
			api.post<BingoView>("/api/casino/bingo/cards", body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			if (isUnauthorized(error)) {
				toastSignedOut();
			} else {
				toast.error(errorMessage(error));
			}
			queryClient.invalidateQueries({ queryKey: BINGO_KEY });
			invalidateMe();
		},
		onSuccess: (view) => {
			attempt.reset();
			putView(queryClient, DRAW_KEY, view);
			playSfx("coin");
			onBought();
			invalidateMe();
		},
	});
}

/** Reads each new number out to a player with cards, never on the first view. */
export function useCallNumbers(round: BingoRound, mine: BingoSeat | null) {
	const count = round.drawn.length;
	const latest = round.drawn[count - 1];
	const cards = mine?.cards;
	const told = useRef(count);
	useEffect(() => {
		if (told.current === count) {
			return;
		}
		told.current = count;
		if (latest === undefined || !cards?.length) {
			return;
		}
		const hit = cards.some(({ cells }) => cells.includes(latest));
		announce(`${bingoLetter(latest)} ${latest}.${hit ? " You have it." : ""}`);
		if (hit) {
			playSfx("tick");
		}
	}, [cards, count, latest]);
}

/** Tells a player what the draw gave them once it is over. */
export function useTellResult(lastNumber: number, seat: BingoSeat | null) {
	const told = useRef(lastNumber);
	useEffect(() => {
		if (told.current === lastNumber) {
			return;
		}
		told.current = lastNumber;
		if (!seat || seat.number !== lastNumber) {
			return;
		}
		if (seat.payout > 0) {
			announce(`The draw is over. You won ${seat.payout} lucky coins.`);
			playSfx("reveal");
		} else {
			announce("The draw is over. No win this time.");
		}
	}, [lastNumber, seat]);
}

/** What `total` cards cost a player who holds `held` of them already. */
export function orderOf(held: number, total: number) {
	const cards = Math.max(0, total - held);
	return {
		cards,
		coins: bingoCost(held, cards),
		withFree: held < BINGO_FREE_CARDS && cards > 0,
	};
}
