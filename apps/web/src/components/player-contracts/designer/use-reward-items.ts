"use client";

import type { RewardItems } from "@hype/contracts/item-rewards";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";

/** Every reward item list of the designer starts with this query key. */
export const REWARD_ITEMS_KEY = ["player-contracts", "reward-items"] as const;

/**
 * The items the signed-in author may offer as a reward: their own tradable
 * copies, or the reward catalogue for staff (from 3 letters on).
 */
export const useRewardItems = (q = "") =>
	useQuery({
		queryFn: () =>
			api.get<RewardItems>("/api/player-contracts/reward-items", { q }),
		queryKey: [...REWARD_ITEMS_KEY, q],
		staleTime: 30_000,
	});
