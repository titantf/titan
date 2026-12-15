// Layout samples for the challenges loading screen: the hub's tabs and three
// category cards, and the community card. Skullet measures the real parts
// drawn from these and hides every word behind its bars; none of it is shown.
import type { CommunityOverview, Hub, HubCategory } from "./types";

const AT = "2026-01-01T12:00:00.000Z";
const ENDS = "2026-01-08T12:00:00.000Z";

const category = (id: string, name: string): HubCategory => ({
	banner: "",
	description: "Challenge group",
	id,
	name,
	sets: [
		{
			bonusAvailable: null,
			bonusMine: null,
			buckets: ["available"],
			categoryId: id,
			challenges: [],
			description: "Challenge set",
			expired: false,
			expiresAt: null,
			hasCode: false,
			host: null,
			id: `${id}-set`,
			lockedBy: [],
			name: "Challenge set",
			plusMonths: 0,
			progressPercent: 0,
			rewards: [],
		},
	],
});

export const SAMPLE_CHALLENGES_HUB: Hub = {
	activeCount: 0,
	activeLimit: 30,
	activeWarning: 25,
	categories: [
		category("sample-a", "Challenge group"),
		category("sample-b", "A longer challenge group"),
	],
	now: AT,
};

export const SAMPLE_COMMUNITY: CommunityOverview = {
	current: {
		challengeName: "Community challenge",
		completedAt: null,
		expiresAt: ENDS,
		goal: 100_000,
		id: "sample-week",
		participants: 120,
		percent: 40,
		progress: 40_000,
		startedAt: AT,
		status: "active",
		topContributors: [],
		week: 1,
	},
	recent: [],
};
