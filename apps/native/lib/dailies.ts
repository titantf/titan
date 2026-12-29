import type {
	DailiesState,
	DailyTask,
	SteamGroupState,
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
 * True for a task that only the website can do: the app shows the forum, but
 * nobody can react there.
 */
export const doneOnWebsite = ({ key }: Pick<DailyTask, "key">): boolean =>
	key === "forumReact";

export const STEAM_GROUP_URL = "https://steamcommunity.com/groups/titantf";

/** Why the Steam group reward cannot be claimed yet; null when it can. */
export function steamGroupBlock(
	state: SteamGroupState | undefined
): { join: boolean; text: string } | null {
	switch (state) {
		case "not-member":
			return { join: true, text: "You are not in the group yet." };
		case "private":
			return {
				join: false,
				text: "Your Steam groups are hidden. Set your Steam profile to public, then check again.",
			};
		case "unavailable":
			return {
				join: false,
				text: "Steam is not answering right now. Try again in a minute.",
			};
		default:
			return null;
	}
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

/**
 * The wait of a claimed task is over, or a new week of playtime rewards has
 * begun, so the loaded state is out of date.
 */
export function resetPassed(
	{
		tasks,
		weeklyResetsAt,
	}: {
		tasks: readonly Pick<DailyTask, "available" | "resetsAt">[];
		weeklyResetsAt?: string;
	},
	now: number
): boolean {
	const passed = (at: string | null | undefined) =>
		Boolean(at) && Date.parse(at ?? "") <= now;
	return (
		passed(weeklyResetsAt) ||
		tasks.some(({ available, resetsAt }) => !available && passed(resetsAt))
	);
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
