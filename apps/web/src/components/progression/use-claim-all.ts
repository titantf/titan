"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useInvalidateMe } from "@/hooks/use-me";
import { api, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { NEWS_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

import type {
	DailiesState,
	DailyClaimResponse,
	DailyTaskKey,
	WeeklyClaimResponse,
} from "./types";

/** The Dailies page's own state. */
export const DAILIES_KEY = ["progression", "dailies"] as const;

type WeeklyKey = DailiesState["weekly"][number]["key"];

/** One reward that waits for a press. */
export type WaitingReward =
	| { key: DailyTaskKey; kind: "task" }
	| { key: WeeklyKey; kind: "week" };

/** Everything the player can claim now; `blocked` cannot be yet. */
export function waitingRewards(
	{ tasks, weekly }: Pick<DailiesState, "tasks" | "weekly">,
	blocked: DailyTaskKey | null
): WaitingReward[] {
	return [
		...tasks
			.filter((t) => t.available && t.manual && t.key !== blocked)
			.map((t) => ({ key: t.key, kind: "task" as const })),
		...weekly
			.filter((tier) => tier.claimable && !tier.claimed)
			.map((tier) => ({ key: tier.key, kind: "week" as const })),
	];
}

/** A collected reward opened again since this state was read. */
export function resetPassed(
	{ tasks, weeklyResetsAt }: Pick<DailiesState, "tasks" | "weeklyResetsAt">,
	now: number
): boolean {
	const passed = (at: string | null | undefined) =>
		Boolean(at) && Date.parse(at ?? "") <= now;
	return (
		passed(weeklyResetsAt) ||
		tasks.some((t) => !t.available && passed(t.resetsAt))
	);
}

/** What the claims paid, in one line. */
export function claimedWords(gems: number, items: readonly string[]): string {
	const paid = gems > 0 ? [countLabel(gems, "gem"), ...items] : items;
	return paid.length > 0 ? `You collected ${paid.join(", ")}.` : "";
}

/**
 * Claims the waiting daily and weekly rewards with one press (#2030), one
 * after the other: each is its own claim on the server, so one that fails
 * does not stop the rest.
 */
export function useClaimAll(queryKey: readonly string[]) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	return useMutation({
		mutationFn: async (rewards: readonly WaitingReward[]) => {
			const items: string[] = [];
			let gems = 0;
			let done = 0;
			let failed: unknown = null;
			// The tasks after the last claim, from the answers.
			let after: Partial<DailiesState> = {};
			for (const { key, kind } of rewards) {
				try {
					if (kind === "task") {
						// biome-ignore lint/performance/noAwaitInLoops: one claim after the other, they pay the same balance
						const paid = await api.post<DailyClaimResponse>(
							`/api/progression/dailies/${key}/claim`
						);
						gems += paid.gems;
						after = paid.state;
					} else {
						const { granted, weekly, weeklyHours } =
							await api.post<WeeklyClaimResponse>(
								`/api/progression/dailies/weekly/${key}/claim`
							);
						items.push(granted.reward);
						after = { ...after, weekly, weeklyHours };
					}
					done += 1;
				} catch (error) {
					failed = error;
				}
			}
			return { after, done, failed, gems, items };
		},
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: NEWS_KEY });
			invalidateMe();
			queryClient.invalidateQueries({ queryKey });
		},
		onSuccess: ({ after, done, failed, gems, items }) => {
			queryClient.setQueryData<DailiesState>(
				queryKey,
				(old) => old && { ...old, ...after }
			);
			if (done > 0) {
				toast.success(`${countLabel(done, "reward")} claimed`, {
					description: claimedWords(gems, items),
				});
			}
			if (failed) {
				toast.error(
					errorMessage(failed, "Could not claim every reward. Try again.")
				);
			}
		},
	});
}
