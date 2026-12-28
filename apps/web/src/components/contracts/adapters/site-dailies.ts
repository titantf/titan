import type { DailiesState, DailyTask } from "@hype/contracts/progression";

import { NO_ACTION, type UnifiedContract, unifiedId } from "../unified";
import { contract } from "./shared";

const DAY_MS = 86_400_000;
const DAILIES_HREF = "/dailies";

/** Next Monday 00:00 UTC, when the collected playtime rewards open again. */
export function nextMondayUtc(now: number): string {
	const today = Math.floor(now / DAY_MS) * DAY_MS;
	const weekday = new Date(today).getUTCDay();
	const days = (8 - weekday) % 7 || 7;
	return new Date(today + days * DAY_MS).toISOString();
}

/**
 * The gems a daily pays: none listed means the streak reward. The first post
 * ever (day 0) pays none, it starts the streak.
 */
function gemRewards(
	gems: number | null,
	streakDay: number
): UnifiedContract["rewards"] {
	if (gems === null) {
		const label = streakDay > 0 ? "Streak reward" : "Starts your streak";
		return [{ amount: 0, kind: "gems", label }];
	}
	return gems > 0 ? [{ amount: gems, kind: "gems" }] : [];
}

/**
 * A gem daily (visit, comment, post...). Open until collected, then done
 * until it resets. Manual ones are claimed on /dailies for now (until the
 * feed's action route); the rest are collected by doing the thing, so Go
 * links to it. The Steam group's links to /dailies too, which checks the
 * membership and has the Join button.
 */
export function fromDailyTask(task: DailyTask, streakDay = 1): UnifiedContract {
	const done = !task.available;
	const title =
		task.key === "post" && task.available && streakDay > 0
			? `${task.title} (Day ${streakDay})`
			: task.title;
	let action = NO_ACTION;
	let detailHref: string | null = task.href || DAILIES_HREF;
	if (!done && task.manual && task.key !== "steamGroup") {
		action = { kind: "claim", label: "Claim" };
		detailHref = DAILIES_HREF;
	} else if (!done) {
		action = { kind: "open", label: "Go" };
	}
	return contract({
		action,
		completedAt: done ? task.lastClaimedAt : null,
		detailHref,
		id: unifiedId("gem", task.key),
		objective: task.hint || task.title,
		rewards: gemRewards(task.gems, streakDay),
		source: "gem",
		status: done ? "done" : "available",
		title,
	});
}

/**
 * A weekly playtime reward and what it pays, with the in-game hours toward
 * it; granted in game when reached, or claimed on /dailies (#1206). The hours
 * are those of the last 7 days, so nothing runs out on Monday: a collected
 * reward opens again then.
 */
export function fromPlaytime(
	w: DailiesState["weekly"][number],
	now: number,
	weeklyHours = 0
): UnifiedContract {
	let action = NO_ACTION;
	if (w.claimable) {
		action = { kind: "claim", label: "Claim" };
	} else if (!w.claimed) {
		action = { kind: null, label: "Play on Titan servers" };
	}
	return contract({
		action,
		detailHref: DAILIES_HREF,
		expiresAt: w.claimed ? nextMondayUtc(now) : null,
		goal: w.hours,
		id: unifiedId("gem", `playtime-${w.key}`),
		objective: `Play ${w.hours} hours on Titan servers within 7 days`,
		progress: w.claimed ? w.hours : Math.min(weeklyHours, w.hours),
		rewards: w.items.map((item) => ({
			amount: item.qty,
			kind: "item" as const,
			label: item.name,
		})),
		source: "gem",
		status: w.claimed ? "done" : "active",
		title: "Weekly playtime",
		unit: "h",
	});
}

export const fromDailies = (
	state: DailiesState,
	now: number
): UnifiedContract[] => [
	...state.tasks.map((t) => fromDailyTask(t, state.streak.day)),
	...state.weekly.map((w) => fromPlaytime(w, now, state.weeklyHours)),
];
