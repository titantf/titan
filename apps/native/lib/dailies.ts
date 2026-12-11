import type { DailyTask } from "@hype/contracts/progression";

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
