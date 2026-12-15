// Layout samples for the daily tasks' loading screen: the real task list's
// shape (titles and hints as the server words them), never shown.
import type { DailiesState, DailyTask } from "./types";

const task = (
	key: DailyTask["key"],
	scope: DailyTask["scope"],
	title: string,
	hint: string,
	gems: number | null,
	manual = false
): DailyTask => ({
	available: true,
	gems,
	hint,
	href: "/dailies",
	key,
	lastClaimedAt: null,
	manual,
	resetsAt: null,
	scope,
	title,
});

export const SAMPLE_DAILIES: DailiesState = {
	gems: 0,
	streak: {
		day: 1,
		maxDay: 7,
		pearls: [1, 2, 3, 4, 5, 6, 7].map((day) => ({
			day,
			done: false,
			gems: day * 10,
		})),
	},
	tasks: [
		task(
			"visit",
			"site",
			"Visit Website",
			"Claim 10 gems for visiting the website",
			10,
			true
		),
		task(
			"comment",
			"site",
			"Leave a Comment",
			"Comment on a post to collect 3 gems",
			3
		),
		task("like", "site", "Like a Post", "Like a post to collect 1 gem", 1),
		task(
			"post",
			"site",
			"Make a Post",
			"Make a post to collect your streak reward",
			null
		),
		task(
			"forumThread",
			"forum",
			"Create a Forum Thread",
			"Create a forum thread to collect 20 gems",
			20
		),
		task(
			"forumComment",
			"forum",
			"Leave a Forum Comment",
			"Comment on a forum thread to collect 3 gems",
			3
		),
		task(
			"forumReact",
			"forum",
			"React to a Forum Thread",
			"React to a forum thread to collect 2 gems",
			2
		),
	],
	weekly: [5, 10, 20].map((hours) => ({
		claimed: false,
		hours,
		key: `weekly-${hours}`,
	})),
};
