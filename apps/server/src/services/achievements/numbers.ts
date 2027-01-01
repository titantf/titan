// The numbers behind the achievement coins of one player, for the in-game
// menu (game/player-menus/achievements.ts) and the news of a new coin
// (./tiers.ts).
import type { AchievementNumbers } from "@hype/contracts/achievements";
import type { mongoose } from "@hype/db";

import { activityCounts } from "../social/activity-score";
import { playtimeOf } from "../social/profile-analysis";
import { buildStats } from "../social/profile-career";
import { casinoStats } from "../social/profile-extras";
import { loadProfileDoc } from "../social/profiles";
import { contractorCoin, contractorRunsOf } from "./contractor";

/**
 * The numbers of the profile view (`getProfileView`), from the same functions,
 * without its ranks, items and tags: those cost more than all of these.
 */
export async function achievementNumbersOf({
	steamId,
	userId,
}: {
	steamId: string;
	userId: mongoose.Types.ObjectId;
}): Promise<AchievementNumbers> {
	const [profile, activity, casino, playtime, runs] = await Promise.all([
		loadProfileDoc(steamId),
		activityCounts(userId),
		casinoStats(userId),
		playtimeOf(steamId),
		contractorRunsOf(userId),
	]);
	return {
		activity,
		casino,
		contractorCoin: contractorCoin(runs, profile.stats?.questsCompleted),
		stats: buildStats(profile, playtime?.total ?? null, runs.all),
	};
}
