"use client";

// Robot raids on the client: today's raid on every row, the player's part in
// it, the weekly guild leaderboard, and the reward to collect. Other players
// defend the same rows, so it is read again every now and then.
import { farmCrop } from "@hype/contracts/farm-catalog";
import type { FarmRaids, RaidCollected } from "@hype/contracts/farm-raid";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { creditsToastIcon } from "@/components/core/credits-toast";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { putAnswer, seenAt } from "@/lib/page-answer";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { FARM_KEY, failureText } from "./use-farm";

const API = "/api/farm/raids";
const RAIDS_KEY = [...FARM_KEY, "raids"] as const;

export function useFarmRaids(initial: FarmRaids) {
	return useQuery({
		initialData: initial,
		initialDataUpdatedAt: seenAt(initial),
		queryFn: () => api.get<FarmRaids>(API),
		queryKey: RAIDS_KEY,
		refetchInterval: livePoll(60_000),
	});
}

/** What a collected reward was: "$5.00 credits and 1 Corn seed". */
function rewardText({ creditsCents, seeds }: RaidCollected): string {
	return [
		creditsCents > 0 ? formatCredits(creditsCents, { unit: true }) : null,
		...seeds.map((id) => `1 ${farmCrop(id).name} seed`),
	]
		.filter(Boolean)
		.join(" and ");
}

export function useCollectRaidReward() {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: () => api.post<RaidCollected>(`${API}/collect`),
		onError: (error) => {
			toast.error(failureText(error));
			queryClient.invalidateQueries({ queryKey: RAIDS_KEY });
		},
		onSuccess: async (result) => {
			await putAnswer(queryClient, RAIDS_KEY, result.state);
			// The seeds are in the player's own bag.
			queryClient.invalidateQueries({ exact: true, queryKey: FARM_KEY });
			invalidateMe();
			toast.success(`Collected ${rewardText(result)}.`, {
				icon: creditsToastIcon,
			});
		},
	});
}
