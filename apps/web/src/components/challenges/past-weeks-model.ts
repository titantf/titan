import type { CommunityOverview, RecentCommunityWeek } from "./types";

/** The last two months. */
const SHOWN = 8;

/** The weeks before the one that runs, newest first. */
export const pastWeeks = (
	data: Pick<CommunityOverview, "current" | "recent">
): RecentCommunityWeek[] =>
	data.recent.filter((w) => w.id !== data.current?.id).slice(0, SHOWN);

/**
 * "Goal reached", or how far it came: never 100% for a goal that was missed
 * by a little.
 */
export function weekResult(
	week: Pick<RecentCommunityWeek, "percent" | "status">
): { reached: boolean; text: string } {
	if (week.status === "completed") {
		return { reached: true, text: "Goal reached" };
	}
	const shown = Math.min(99, Math.max(0, Math.floor(week.percent)));
	return { reached: false, text: `Goal missed at ${shown}%` };
}
