// Daily activity rewards earned by actually doing the action. Thin adapter
// over the progression package's `awardDailyTask` (the single source of truth
// for cooldowns, streak math and gem amounts): social calls it server-side
// right after a post / comment / like succeeds, so rewards can no longer be
// claimed without doing the action (legacy client-driven collect_* vuln).
import {
	awardDailyTask,
	DailyError,
	nextStreak as progressionNextStreak,
} from "../progression/dailies";

export type DailyTask = "post" | "like" | "comment";

export interface DailyReward {
	gems: number;
	streak?: number;
	task: DailyTask;
}

/** Streak after a claim: +1, wrapping 7 → 1 (legacy collect_dailypost). */
export const nextStreak = progressionNextStreak;

/**
 * Try to award a daily task. Returns the reward, or null while on cooldown
 * (or when the profile is missing). Call it AFTER the action committed.
 */
export async function claimDaily(
	userId: string,
	task: DailyTask,
	{ now }: { now?: Date } = {}
): Promise<DailyReward | null> {
	try {
		const result = await awardDailyTask(userId, task, { now });
		return { gems: result.gems, streak: result.streak, task };
	} catch (error) {
		if (error instanceof DailyError) {
			return null;
		}
		throw error;
	}
}
