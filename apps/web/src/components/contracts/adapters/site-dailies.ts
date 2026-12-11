import type { DailiesState, DailyTask } from "@hype/contracts/progression";
import type { UnifiedContract } from "../unified";
import { NO_ACTION, unifiedId } from "../unified";
import { contract } from "./shared";

const DAY_MS = 86_400_000;
const DAILIES_HREF = "/dailies";

/** Next Monday 00:00 UTC, when the playtime rewards reset. */
export function nextMondayUtc(now: number): string {
	const today = Math.floor(now / DAY_MS) * DAY_MS;
	const weekday = new Date(today).getUTCDay();
	const days = (8 - weekday) % 7 || 7;
	return new Date(today + days * DAY_MS).toISOString();
}

/** The gems a daily pays: none listed means the streak reward. */
function gemRewards(gems: number | null): UnifiedContract["rewards"] {
	if (gems === null) {
		return [{ amount: 0, kind: "gems", label: "Streak reward" }];
	}
	return gems > 0 ? [{ amount: gems, kind: "gems" }] : [];
}

/**
 * A gem daily (visit, comment, post...). Open until collected, then done
 * until it resets. Manual ones are claimed on /dailies for now (until the
 * feed's action route); the rest are collected by doing the thing, so Go
 * links to it.
 */
export function fromDailyTask(task: DailyTask, streakDay = 1): UnifiedContract {
	const done = !task.available;
	const title =
		task.key === "post" && task.available
			? `${task.title} (Day ${streakDay})`
			: task.title;
	let action = NO_ACTION;
	let detailHref: string | null = task.href || DAILIES_HREF;
	if (!done && task.manual) {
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
		rewards: gemRewards(task.gems),
		source: "gem",
		status: done ? "done" : "available",
		title,
	});
}

/** A weekly playtime reward; collected in game, resets on Monday. */
export function fromPlaytime(
	w: DailiesState["weekly"][number],
	now: number
): UnifiedContract {
	return contract({
		action: w.claimed ? NO_ACTION : { kind: null, label: "Collected in game" },
		detailHref: DAILIES_HREF,
		expiresAt: nextMondayUtc(now),
		id: unifiedId("gem", `playtime-${w.key}`),
		objective: `Play ${w.hours} hours on Titan servers this week`,
		source: "gem",
		status: w.claimed ? "done" : "active",
		title: "Weekly playtime",
	});
}

export const fromDailies = (
	state: DailiesState,
	now: number
): UnifiedContract[] => [
	...state.tasks.map((t) => fromDailyTask(t, state.streak.day)),
	...state.weekly.map((w) => fromPlaytime(w, now)),
];
