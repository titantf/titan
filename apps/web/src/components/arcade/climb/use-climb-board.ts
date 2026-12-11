"use client";

import type { ClimbLeaderboard } from "@hype/contracts/climb";
import { useQuery } from "@tanstack/react-query";

import { livePoll } from "@/lib/query-policy";

import { CLIMB_BOARD_KEY, fetchBoard } from "./climb-api";

/** The Climb leaderboard, read once a minute while the page is open. */
export function useClimbBoard() {
	return useQuery<ClimbLeaderboard>({
		queryFn: fetchBoard,
		queryKey: CLIMB_BOARD_KEY,
		refetchInterval: livePoll(60_000),
		staleTime: 30_000,
	});
}

export interface Bests {
	all: number;
	today: number;
}

/**
 * The player's bests: this browser's, raised to the account's saved ones
 * (the leaderboard's own rows) when signed in.
 */
export function useClimbBests(local: Bests, day: number): Bests {
	const { data } = useClimbBoard();
	const today = data?.day === day ? (data.today.me?.floor ?? 0) : 0;
	return {
		all: Math.max(local.all, data?.allTime.me?.floor ?? 0),
		today: Math.max(local.today, today),
	};
}
