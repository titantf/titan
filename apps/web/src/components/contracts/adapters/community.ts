import type { CommunityWeek } from "@hype/contracts/challenges";
import { COMMUNITY_GOAL_REWARD } from "@hype/contracts/community-rewards";

import type {
	CommunityMilestone,
	SeasonGoalData,
	WeeklyGoalData,
} from "@/components/community/types";

import type { ContractRewardLine, UnifiedContract } from "../unified";
import { unifiedId } from "../unified";
import { contract } from "./shared";

const milestoneLines = (m: CommunityMilestone[]): ContractRewardLine[] =>
	m.map((x) => ({
		amount: 1,
		kind: x.kind === "crate" ? "crate" : "item",
		label: x.reward,
	}));

/**
 * The weekly community challenge that runs today (/api/challenges/community).
 * Everyone who chips in gets a Legendary chest when the goal is met; what the
 * top places get on top is on the page it opens.
 */
export function fromCommunityWeek(week: CommunityWeek): UnifiedContract {
	const done = week.status === "completed";
	return contract({
		action: { kind: "open", label: "Details" },
		completedAt: done ? week.completedAt : null,
		detailHref: "/contracts/community",
		expiresAt: week.expiresAt,
		goal: week.goal,
		id: unifiedId("community", week.id),
		objective: week.challengeName,
		progress: week.progress,
		rewards: [
			{
				amount: 1,
				kind: "crate",
				label: COMMUNITY_GOAL_REWARD,
				quality: "Legendary",
			},
		],
		source: "community",
		startsAt: week.startedAt,
		status: done ? "done" : "active",
		title: `Community week ${week.week}`,
	});
}

/** The new weekly community goal (components/community). */
export function fromWeeklyGoal(
	goal: WeeklyGoalData,
	id = "weekly-goal"
): UnifiedContract {
	const done = goal.goal > 0 && goal.current >= goal.goal;
	return contract({
		expiresAt: goal.endsAt,
		goal: goal.goal,
		id: unifiedId("community", id),
		objective: goal.objective,
		progress: goal.current,
		rewards: milestoneLines(goal.milestones),
		source: "community",
		status: done ? "done" : "active",
		title: goal.title,
		unit: goal.unit,
	});
}

/** The season community goal: one meter over three tracks, in percent. */
export function fromSeasonGoal(goal: SeasonGoalData): UnifiedContract {
	return contract({
		expiresAt: goal.season.endsAt,
		goal: 100,
		id: unifiedId("community", `season-${goal.season.number}`),
		objective: `Season ${goal.season.number} community goal`,
		progress: Math.floor(goal.percent),
		rewards: milestoneLines(goal.milestones),
		source: "community",
		startsAt: goal.season.startsAt,
		status: goal.percent >= 100 ? "done" : "active",
		title: goal.season.name,
		unit: "%",
	});
}
