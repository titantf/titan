"use client";

import type { ChallengeTarget } from "@hype/contracts/challenge-now";
import { CHALLENGE_TITLE_MAX } from "@hype/contracts/challenge-now-limits";

import { useStartChallenge } from "../challenge-now/use-challenge";

/**
 * No server has it on yet: "Challenge now" (#1894) gets one, and its bar
 * connects the player. `target` is what the player wants (an
 * `interestedKey`), so the others see the same server.
 */
export function useStartWanted(target: string, onStarted?: () => void) {
	const start = useStartChallenge();
	return {
		busy: start.isPending,
		press: ({ play, title }: { play: ChallengeTarget; title: string }) =>
			start.mutate(
				{
					target: play,
					title: title.slice(0, CHALLENGE_TITLE_MAX),
					wants: target,
				},
				{ onSuccess: onStarted }
			),
	};
}
