import type {
	DailiesState,
	DailyTask,
	WeeklyPlaytimeTier,
} from "@hype/contracts/progression";

/**
 * What a daily task row offers. Only manual tasks are claimed by tapping;
 * the others are collected automatically once done (a claim before that is
 * answered with 409 NOT_COMPLETED), so the row links to the task instead.
 */
export function dailyTaskAction(
	task: Pick<DailyTask, "available" | "manual">
): "claim" | "go" | "done" {
	if (!task.available) {
		return "done";
	}
	return task.manual ? "claim" : "go";
}

/**
 * Spoken/printed reward of a daily task: "N gems", or "streak reward" for a
 * task that pays no gems itself (`gems: null`, the activity post).
 */
export function dailyRewardLabel(gems: DailyTask["gems"]): string {
	if (gems === null) {
		return "streak reward";
	}
	return `${gems} ${gems === 1 ? "gem" : "gems"}`;
}

/** Claims a weekly playtime reward (once per tier per week). */
export const weeklyClaimPath = (tier: WeeklyPlaytimeTier["key"]): string =>
	`/api/progression/dailies/weekly/${encodeURIComponent(tier)}/claim`;

/**
 * What a weekly playtime tile says. A tier reached while playing is granted
 * at once; one that is not (as after the Monday reset) waits for a claim.
 */
export function weeklyTierView(
	tier: Pick<WeeklyPlaytimeTier, "claimable" | "claimed" | "hours">,
	weeklyHours: number
): { claim: boolean; label: string; text: string } {
	const played = `${Math.min(weeklyHours, tier.hours)} / ${tier.hours} h`;
	const spoken = `${tier.hours} hours played this week`;
	if (tier.claimed) {
		return { claim: false, label: `${spoken}: claimed`, text: "Claimed" };
	}
	return tier.claimable
		? { claim: true, label: `${spoken}: ready to claim`, text: played }
		: { claim: false, label: `${spoken}: not reached yet`, text: played };
}

/** The dailies with one weekly tier shown as claimed, until the answer is in. */
export const withWeeklyClaimed = (
	state: DailiesState,
	key: WeeklyPlaytimeTier["key"]
): DailiesState => ({
	...state,
	weekly: state.weekly.map((tier) =>
		tier.key === key ? { ...tier, claimable: false, claimed: true } : tier
	),
});
