"use client";

import type {
	ClaimResponse,
	DailyGamesResponse,
	GameId,
	GameMove,
	PlayResponse,
	PlayView,
	Reward,
} from "@hype/contracts/daily-games/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { withReplay } from "@/components/arcade/fortune/fortune-replay";
import { useInvalidateInventory } from "@/components/inventory/hooks";
import { ApiError, api, outcomeUncertain } from "@/lib/api-client";
import { seenAt } from "@/lib/page-answer";
import { livePoll } from "@/lib/query-policy";
import { serverAhead } from "@/lib/server-clock";
import { toast } from "@/lib/toast";

const API = "/api/arcade/daily";
const DAILY_KEY = ["arcade", "daily"] as const;
/** The clock only shows hours and minutes. */
const CLOCK_MS = 10_000;
/** How often the page asks for the new day once the old one is over. */
const NEW_DAY_MS = 30_000;

type Action =
	| { kind: "claim" }
	| { game: GameId; kind: "start" }
	| { kind: "move"; move: GameMove; play: PlayView };
type Answer = ClaimResponse | PlayResponse;

/**
 * One action. A slow or broken answer is asked for again with the same key,
 * so the player gets the result of the first try, never a second play.
 */
const send = (action: Action): Promise<Answer> =>
	withReplay<Answer>((idempotencyKey) => {
		if (action.kind === "claim") {
			return api.post<ClaimResponse>(`${API}/claim`, {}, { idempotencyKey });
		}
		if (action.kind === "start") {
			return api.post<PlayResponse>(
				`${API}/plays`,
				{ game: action.game },
				{ idempotencyKey }
			);
		}
		const { move, play } = action;
		return api.post<PlayResponse>(
			`${API}/plays/${play.id}/moves`,
			{ ...move, turn: play.turn },
			{ idempotencyKey }
		);
	});

/** What the player reads when an action failed after every retry. */
const failureText = (error: unknown): string =>
	error instanceof ApiError && !outcomeUncertain(error)
		? error.message
		: "The game did not answer in time. The page is refreshed, so check it before you try again.";

/** The server's time in ms, from its own at first so both draw the same page. */
function useClock(start: number): number {
	const [now, setNow] = useState(start);
	useEffect(() => {
		const tick = () => setNow(Date.now() + serverAhead());
		tick();
		const id = setInterval(tick, CLOCK_MS);
		return () => clearInterval(id);
	}, []);
	return now;
}

const dayIsOver = (data: DailyGamesResponse | undefined): boolean =>
	Boolean(
		data?.state &&
			Date.parse(data.state.nextResetAt) <= Date.now() + serverAhead()
	);

/**
 * Daily Games against the API. The server holds the coins, the week and the
 * open play, so a reload or another device shows the same. Only a finished
 * play that is still on the table lives here.
 */
export function useDailyGames(initial: DailyGamesResponse, serverNow: number) {
	const queryClient = useQueryClient();
	// The balances and the items: a payout can hold both.
	const refreshPaid = useInvalidateInventory();
	const now = useClock(serverNow);
	const [finished, setFinished] = useState<PlayView | null>(null);
	const [weeklyBonus, setWeeklyBonus] = useState<Reward[] | null>(null);
	/** Locks at the press itself; `isPending` only does a moment later. */
	const busy = useRef(false);

	const { data } = useQuery({
		initialData: initial,
		initialDataUpdatedAt: seenAt(initial),
		queryFn: () => api.get<DailyGamesResponse>(API),
		queryKey: DAILY_KEY,
		refetchInterval: livePoll<DailyGamesResponse>((read) =>
			dayIsOver(read) ? NEW_DAY_MS : false
		),
	});

	const action = useMutation({
		meta: { refreshed: true },
		mutationFn: send,
		onError: (error) => {
			toast.error(failureText(error));
			queryClient.invalidateQueries({ queryKey: DAILY_KEY });
			// It may have gone through and paid.
			if (outcomeUncertain(error)) {
				refreshPaid();
			}
		},
		onSettled: () => {
			busy.current = false;
		},
		onSuccess: async (answer) => {
			// A read that began before this answer would put the old state back.
			await queryClient.cancelQueries({ queryKey: DAILY_KEY });
			if ("play" in answer) {
				setFinished(answer.play.done ? answer.play : null);
			} else {
				setWeeklyBonus(answer.weeklyBonus);
			}
			queryClient.setQueryData<DailyGamesResponse>(DAILY_KEY, (old) => ({
				state: answer.state,
				weeklyBonus: old?.weeklyBonus ?? initial.weeklyBonus,
			}));
			if ("play" in answer ? answer.play.done : answer.weeklyBonus) {
				refreshPaid();
			}
		},
	});
	const act = (next: Action) => {
		if (busy.current) {
			return;
		}
		busy.current = true;
		action.mutate(next);
	};

	const play = finished ?? data.state?.openPlay ?? null;
	return {
		claim: () => act({ kind: "claim" }),
		closePlay: () => setFinished(null),
		dismissBonus: () => setWeeklyBonus(null),
		move: (move: GameMove) => {
			if (play && !play.done) {
				act({ kind: "move", move, play });
			}
		},
		now,
		pending: action.isPending,
		play,
		publicBonus: data.weeklyBonus,
		start: (game: GameId) => act({ game, kind: "start" }),
		state: data.state,
		weeklyBonus,
	};
}
