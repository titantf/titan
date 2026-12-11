// Daily forum rewards (legacy collect_dailyforumthread / collect_dailyforumcomment /
// collect_dailyforumreact: 20 / 3 / 2 gems once per 24 h). Legacy decided
// eligibility in the browser and then called a separate endpoint; here the
// forum awards the reward server-side, inside the same transaction as the
// action, through the progression package's `awardDailyTask` (atomic cooldown
// gate → a double-click / parallel requests pay out at most once).
import type {
	DailyReward as DailyRewardResult,
	ForumDailyKind,
} from "@hype/contracts/forum";
import {
	awardDailyTask,
	DAILY_TASK_DEFS,
	DailyError,
} from "../progression/dailies";
import type { ClientSession, ObjectId } from "./mongo";

export type {
	DailyReward as DailyRewardResult,
	ForumDailyKind,
} from "@hype/contracts/forum";

/** Gems per daily forum task (owned by progression; legacy 20 / 3 / 2). */
export const FORUM_DAILY_REWARDS: Record<ForumDailyKind, number> = {
	forumComment: DAILY_TASK_DEFS.forumComment.gems ?? 0,
	forumReact: DAILY_TASK_DEFS.forumReact.gems ?? 0,
	forumThread: DAILY_TASK_DEFS.forumThread.gems ?? 0,
};

/**
 * Award the daily task `kind` for `userId` if it is off cooldown. Returns the
 * gems credited (0 when already claimed in the last 24 h). Joins `session`
 * when given, otherwise runs its own transaction.
 */
export async function claimDailyForumReward(
	userId: string | ObjectId,
	kind: ForumDailyKind,
	options: { session?: ClientSession | null; refId?: string } = {}
): Promise<DailyRewardResult> {
	try {
		const result = await awardDailyTask(userId, kind, {
			session: options.session,
		});
		return { gems: result.gems, kind };
	} catch (error) {
		// ON_COOLDOWN (or no profile): the action itself still succeeds.
		if (error instanceof DailyError) {
			return { gems: 0, kind };
		}
		throw error;
	}
}
