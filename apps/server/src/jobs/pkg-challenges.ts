// Work package: challenges. Extra scheduled jobs owned by this package (append here).
import {
	completeCommunityChallenge,
	refreshCommunityChallenge,
} from "../services/challenges/community";
import type { Job } from "./types";
import { defineJob } from "./types";

/**
 * communitychallenge_refresh.php: starts the next weekly community challenge
 * when none is running (weeks end next Wednesday 00:00 UTC). The delayed
 * job queue runs it at the running week's `expiresAt` (jobs/stream/arm-rules.ts),
 * so the next week starts right away; this hourly schedule is the backstop.
 * A no-op while a week is running.
 */
export const communityChallengeRefresh = defineJob({
	name: "community-challenge-refresh",
	async run(ctx) {
		const result = await refreshCommunityChallenge();
		ctx.log("refresh", result);
		return result;
	},
	schedule: "6 * * * *",
});

/**
 * communitychallenge_complete.php: rewards every participant with a
 * Legendary chest once the current week reaches its goal (once per week).
 * Contributions complete the week inline; this is the backstop sweep.
 */
const communityChallengeComplete = defineJob({
	name: "community-challenge-complete",
	async run(ctx) {
		const result = await completeCommunityChallenge();
		if (result.completed) {
			ctx.log("completed", result);
		}
		return result;
	},
	schedule: "*/10 * * * *",
});

export const challengesJobs: Job[] = [
	communityChallengeRefresh,
	communityChallengeComplete,
];
