"use client";

/**
 * The player's side of the pond outside a round: the basket, the book and the
 * week's pay. Every answer of the server is the whole state after it.
 */
import type {
	FishingBoard,
	FishingReelResult,
	FishingReleaseResult,
	FishingSellResult,
	FishingState,
} from "@hype/contracts/fishing";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useNewDay } from "@/components/arcade/new-day";
import { showPlayReward } from "@/components/arcade/play-reward";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { useInvalidateMe } from "@/hooks/use-me";
import { ApiError, api, outcomeUncertain } from "@/lib/api-client";
import { countLabel, formatCredits } from "@/lib/format";
import { putAnswer, seenAt } from "@/lib/page-answer";
import { livePoll } from "@/lib/query-policy";
import { playTf2Sound } from "@/lib/tf2-sound-player";
import { toast } from "@/lib/toast";

const FISHING_KEY = ["fishing"] as const;
const BOARD_KEY = ["fishing-board"] as const;

/** The catches an order is about; none named means the whole basket. */
export interface BasketOrder {
	ids?: string[];
}

export function useFishing(initial: FishingState) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const put = useCallback(
		(state: FishingState) => putAnswer(queryClient, FISHING_KEY, state),
		[queryClient]
	);
	const refresh = useCallback(() => {
		queryClient.invalidateQueries({ queryKey: FISHING_KEY });
	}, [queryClient]);
	const failed = (error: unknown) => {
		toast.error(
			error instanceof ApiError
				? error.message
				: "The pond did not answer. Try again."
		);
		refresh();
	};

	const query = useQuery({
		initialData: initial,
		initialDataUpdatedAt: seenAt(initial),
		queryFn: () => api.get<FishingState>("/api/fishing"),
		queryKey: FISHING_KEY,
	});
	useNewDay(query.data.now, query.dataUpdatedAt, refresh);

	const onLanded = (result: FishingReelResult) => {
		put(result.state);
		if (!result.item) {
			return;
		}
		queryClient.invalidateQueries({ queryKey: BOARD_KEY });
		if (result.play) {
			invalidateMe();
			showPlayReward(result.play);
		}
	};

	const sell = useMutation({
		meta: { refreshed: true },
		mutationFn: (order: BasketOrder) =>
			api.post<FishingSellResult>("/api/fishing/sell", order),
		onError: (error) => {
			failed(error);
			// It may have gone through and paid.
			if (outcomeUncertain(error)) {
				invalidateMe();
			}
		},
		onSuccess: async (result) => {
			await put(result.state);
			invalidateMe();
			playTf2Sound("coins");
			toast.success(
				`Sold ${countLabel(result.count, "catch", "catches")} for ${formatCredits(result.creditsCents, { unit: true })}.`,
				{ icon: creditsToastIcon }
			);
			showPlayReward(result.play);
		},
	});
	const release = useMutation({
		meta: { refreshed: true },
		mutationFn: (order: BasketOrder) =>
			api.post<FishingReleaseResult>("/api/fishing/release", order),
		onError: failed,
		onSuccess: async (result) => {
			await put(result.state);
			playTf2Sound("jar-splash", { volume: 0.5 });
		},
	});

	return { onLanded, refresh, release, sell, state: query.data };
}

/** This week's heaviest catches, read once a minute while they are shown. */
export const useFishingBoard = () =>
	useQuery({
		queryFn: () => api.get<FishingBoard>("/api/fishing/board"),
		queryKey: BOARD_KEY,
		refetchInterval: livePoll(60_000),
		staleTime: 30_000,
	});
