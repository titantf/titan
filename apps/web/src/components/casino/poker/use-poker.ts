"use client";

import type {
	PokerCards,
	PokerLeaveInput,
	PokerMoveInput,
	PokerSeat,
	PokerSitInput,
	PokerSitOutInput,
	PokerTopUpInput,
	PokerView,
} from "@hype/contracts/poker";
import type { PokerTable } from "@hype/contracts/poker-rules";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { useInvalidateMe } from "@/hooks/use-me";
import { announce } from "@/lib/a11y";
import { api, errorMessage, isUnauthorized } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { POKER_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { playSfx } from "@/lib/sfx";
import { toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";
import { putView } from "../tables/put-view";
import { alreadyPaid } from "../tables/repeat-bet";
import { useRoundClock } from "../tables/use-round-clock";
import { POKER_API } from "./paths";
import { newerView, winnersOf } from "./table-state";
import { type CoinWords, tableNews } from "./words";

const NO_CARDS: readonly string[] = [];

const tableKey = (table: PokerTable) => [...POKER_KEY, "table", table] as const;

export function usePokerTable(table: PokerTable, initial: PokerView | null) {
	const query = useQuery({
		placeholderData: initial?.table === table ? initial : undefined,
		queryFn: () => api.get<PokerView>(POKER_API.table, { table }),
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

/* ------------------------------- own cards -------------------------------- */

/** The answer can be one hand ahead of the table: then it is asked again. */
async function readCards(table: PokerTable, number: number) {
	const answer = await api.get<PokerCards>(POKER_API.cards, { table });
	if (answer.round !== number) {
		throw new Error("The cards are of another hand");
	}
	return answer.cards;
}

/**
 * The viewer's two cards in hand `number`. They are asked for once, while that
 * hand runs, and stay on the page until the next deal. The key is not under
 * POKER_KEY: what the others do never asks for them again.
 */
export function useOwnCards({
	number,
	playing,
	seat,
	table,
}: {
	number: number;
	playing: boolean;
	/** The viewer's chair, or null. */
	seat: PokerSeat | null;
	table: PokerTable;
}): readonly string[] {
	const inHand = Boolean(seat?.hand);
	const { data } = useQuery({
		enabled: playing && inHand,
		queryFn: () => readCards(table, number),
		queryKey: ["casino", "poker-cards", table, number, seat?.user?.id ?? ""],
		retry: 5,
		retryDelay: 1000,
		staleTime: Number.POSITIVE_INFINITY,
	});
	return inHand && data ? data : NO_CARDS;
}

/* -------------------------------- requests -------------------------------- */

/** One Idempotency-Key per request body: sending it again never pays twice. */
function useTablePost<Body>(
	path: string,
	{
		inline = false,
		onDone,
	}: {
		/** The page shows the error where the request was made, not a toast. */
		inline?: boolean;
		onDone?: () => void;
	} = {}
) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const attempt = useAttemptKey();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: (body: Body) =>
			api.post<PokerView>(path, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			if (alreadyPaid(error)) {
				onDone?.();
			}
			if (isUnauthorized(error)) {
				toastSignedOut();
			} else if (!inline) {
				toast.error(errorMessage(error));
			}
			queryClient.invalidateQueries({ queryKey: POKER_KEY });
			invalidateMe();
		},
		onSuccess: (view) => {
			attempt.reset();
			putView(queryClient, tableKey(view.table), view);
			onDone?.();
			invalidateMe();
		},
	});
}

export const useMakeMove = () => useTablePost<PokerMoveInput>(POKER_API.moves);

export const useSitDown = (onDone: () => void) =>
	useTablePost<PokerSitInput>(POKER_API.sit, { inline: true, onDone });

export const useTopUp = (onDone: () => void) =>
	useTablePost<PokerTopUpInput>(POKER_API.topUp, { inline: true, onDone });

export const useSitOut = () => useTablePost<PokerSitOutInput>(POKER_API.sitOut);

export const useLeaveTable = () =>
	useTablePost<PokerLeaveInput>(POKER_API.leave);

/* ---------------------------------- news ---------------------------------- */

/** Says and plays what changed at the table, never the first view. */
export function useTableNews(
	view: PokerView,
	cards: readonly string[],
	/** How an amount is said, where the coins are not lucky coins. */
	coinWords?: CoinWords
): void {
	const told = useRef(view);
	useEffect(() => {
		const before = told.current;
		if (before === view) {
			return;
		}
		told.current = view;
		const news = tableNews(before, view, cards, coinWords);
		if (!news) {
			return;
		}
		announce(news);
		const { last, mine, round } = view;
		if (last && last.number !== before.last?.number) {
			const won = winnersOf(last).some(({ seat }) => seat.place === mine);
			playSfx(won ? "reveal" : "tick");
		} else if (mine !== null && round.turn === mine) {
			playSfx("tick");
		}
	}, [cards, coinWords, view]);
}

/**
 * True when the viewer lost the chair without asking to leave: the table gives
 * a chair away after missed hands or a long break.
 */
export function useLostChair(mine: number | null): {
	/** Call it when the viewer asks to leave. */
	leaves: () => void;
	lost: boolean;
} {
	const [lost, setLost] = useState(false);
	const before = useRef(mine);
	const asked = useRef(false);
	useEffect(() => {
		if (before.current !== null && mine === null) {
			setLost(!asked.current);
			asked.current = false;
		} else if (mine !== null) {
			setLost(false);
		}
		before.current = mine;
	}, [mine]);
	return {
		leaves: () => {
			asked.current = true;
		},
		lost,
	};
}
