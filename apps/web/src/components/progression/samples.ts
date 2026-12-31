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
	battleStreak: {
		activeMinutes: 0,
		days: 0,
		doneToday: false,
		gems: 5,
		kills: 0,
		maxGems: 35,
		minKills: 10,
		minMinutes: 20,
	},
	gems: 0,
	streak: {
		day: 1,
		maxDay: 7,
		pearls: [1, 2, 3, 4, 5, 6, 7].map((day) => ({
			day,
			done: false,
			gems: day * 10,
			...(day === 7
				? { chest: { name: "Uncommon Chest", quality: "Uncommon" } }
				: {}),
		})),
	},
	tasks: [
		task(
			"visit",
			"site",
			"Visit the website",
			"Claim 10 gems for visiting the website",
			10,
			true
		),
		task(
			"steamGroup",
			"site",
			"Steam group",
			"Members of our Steam group get 5 gems a day, 10 with Titan+",
			5,
			true
		),
		task(
			"comment",
			"site",
			"Leave a comment",
			"Comment on a post to collect 3 gems",
			3
		),
		task("like", "site", "Like a post", "Like a post to collect 1 gem", 1),
		task(
			"post",
			"site",
			"Make a post",
			"Make a post to collect your streak reward",
			null
		),
		task(
			"arcade",
			"site",
			"Play the arcade",
			"Play an arcade game to collect 5 gems",
			5
		),
		task(
			"forumThread",
			"forum",
			"Create a forum thread",
			"Create a forum thread to collect 20 gems",
			20
		),
		task(
			"forumComment",
			"forum",
			"Leave a forum comment",
			"Comment on a forum thread to collect 3 gems",
			3
		),
		task(
			"forumReact",
			"forum",
			"React to a forum thread",
			"React to a forum thread to collect 2 gems",
			2
		),
	],
	weekly: [
		{
			claimable: false,
			claimed: false,
			hours: 10,
			items: [
				{ name: "Epic Chest", quality: "Epic", qty: 1 },
				{ name: "Supply Drop Fragment", quality: "Legendary", qty: 1 },
			],
			key: "h10",
			reward: "Epic Chest + Supply Drop Fragment",
		},
		{
			claimable: false,
			claimed: false,
			hours: 25,
			items: [
				{ name: "Legendary Chest", quality: "Legendary", qty: 1 },
				{ name: "Supply Drop Fragment", quality: "Legendary", qty: 2 },
			],
			key: "h25",
			reward: "Legendary Chest + 2x Supply Drop Fragments",
		},
		{
			claimable: false,
			claimed: false,
			hours: 50,
			items: [
				{ name: "Legendary Chest", quality: "Legendary", qty: 1 },
				{ name: "Epic Chest", quality: "Epic", qty: 1 },
				{ name: "Supply Drop Fragment", quality: "Legendary", qty: 5 },
			],
			key: "h50",
			reward: "Legendary Chest + Epic Chest + 5x Supply Drop Fragments",
		},
	],
	weeklyHours: 0,
};
