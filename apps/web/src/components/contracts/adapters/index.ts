/**
 * Pure adapters from each feature's API shape to UnifiedContract (the feed's
 * UniversalContract). The fallback and preview path until GET
 * /api/contracts/feed ships; they never call an API.
 */
export { fromAvailableContract, fromMyContract, taskProgress } from "./board";
export { challengeSetStatus, fromChallengeHub, fromHubSet } from "./challenges";
export {
	fromCommunityWeek,
	fromSeasonGoal,
	fromWeeklyGoal,
} from "./community";
export { fromContractCard, fromContractSet } from "./daily-weekly";
export { fromMission, missionDifficulty } from "./missions";
export { fromActiveQuest, fromGalleryQuest, fromQuests } from "./quests";
export { contract, currencyRewards } from "./shared";
export {
	fromDailies,
	fromDailyTask,
	fromPlaytime,
	nextMondayUtc,
} from "./site-dailies";
