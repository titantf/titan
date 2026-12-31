// The season's community goal (#532): every player's season stats add up on
// three tracks, and the average of the three fills one meter with milestones.
// The server counts and pays it (apps/server services/progression/seasons/
// goal.ts); the Community contract page draws it. Import free, so a client
// component can use it.
import type { SeasonChestTier } from "./season-rewards";

export type CommunityMilestoneKind =
	"credits" | "crate" | "boost" | "frame" | "badge" | "nameStyle" | "passXp";

export interface CommunityMilestone {
	kind: CommunityMilestoneKind;
	paidToYou: boolean;
	/** 50, 100, 150 (weekly) or 20 to 100 (season). */
	percent: number;
	reached: boolean;
	/** "500 credits", "Legendary chest", "Double XP for 48 hours". */
	reward: string;
	/** Past 100%: sits on the meter's overdrive section. */
	stretch?: boolean;
}

export interface CommunityContributor {
	amount: number;
	avatarUrl?: string | null;
	href?: string;
	name: string;
	rank: number;
}

export interface CommunityTrack {
	current: number;
	goal: number;
	id: string;
	label: string;
	unit: string;
}

export interface SeasonGoalData {
	/** The 60% server-wide XP boost, while it runs. */
	boostActiveUntil: string | null;
	milestones: CommunityMilestone[];
	/** The season meter: the average of the tracks' percents, 0 to 100. */
	percent: number;
	/** SeasonLook-compatible. */
	season: { endsAt: string; name: string; number: number; startsAt: string };
	top: CommunityContributor[];
	/** Three tracks. */
	tracks: CommunityTrack[];
	/** Null when signed out. */
	you: { contributed: boolean; hours: number; qualifies: boolean } | null;
}

/** GET /api/progression/seasons/goal; null while the season has no goal yet. */
export interface SeasonGoalResponse {
	goal: SeasonGoalData | null;
}

export const SEASON_GOAL_TRACK_IDS = ["healing", "kills", "rounds"] as const;
export type SeasonGoalTrackId = (typeof SEASON_GOAL_TRACK_IDS)[number];
export type SeasonGoalAmounts = Record<SeasonGoalTrackId, number>;

interface SeasonGoalTrack {
	id: SeasonGoalTrackId;
	label: string;
	/** The smallest goal, so a quiet season before it never gives one for free. */
	least: number;
	/** The season stats that count for it. */
	stats: readonly ("healing" | "kills" | "robotKills" | "roundsWon")[];
	unit: string;
}

/** The three tracks, in the order they are shown. */
export const SEASON_GOAL_TRACKS: readonly SeasonGoalTrack[] = [
	{
		id: "kills",
		label: "Players and robots beaten",
		least: 1000,
		stats: ["kills", "robotKills"],
		unit: "kills",
	},
	{
		id: "rounds",
		label: "Rounds won",
		least: 100,
		stats: ["roundsWon"],
		unit: "rounds",
	},
	{
		id: "healing",
		label: "Healing given",
		least: 1_000_000,
		stats: ["healing"],
		unit: "health",
	},
];

/** The server-wide XP boost of the 60% milestone: double XP for two days. */
export const SEASON_GOAL_BOOST = {
	hours: 48,
	kind: "xp",
	strength: 100,
} as const;

/** The milestones: a chest for every player who qualifies, or the boost. */
export const SEASON_GOAL_MILESTONES: readonly {
	/** Null: the server boost. */
	chest: SeasonChestTier | null;
	percent: number;
	reward: string;
}[] = [
	{ chest: "uncommon", percent: 20, reward: "Uncommon chest" },
	{ chest: "rare", percent: 40, reward: "Rare chest" },
	{ chest: null, percent: 60, reward: "Double XP for 48 hours" },
	{ chest: "epic", percent: 80, reward: "Epic chest" },
	{ chest: "legendary", percent: 100, reward: "Legendary chest" },
];

/** Season hours needed to qualify, next to adding to any track. */
export const SEASON_QUALIFY_HOURS = 2;

/** The goal asks for this much more than the pace it is made from. */
export const SEASON_GOAL_GROWTH = 1.1;

/** Without a season before it, a goal is made from this many days of its own. */
export const SEASON_GOAL_PACE_DAYS = 7;

/** Up to two leading digits: 14,157 becomes 15,000. */
function roundGoal(value: number): number {
	const step = 10 ** Math.max(0, Math.floor(Math.log10(value)) - 1);
	return Math.ceil(value / step) * step;
}

/** The goal of each track: the pace of `days` days over the whole season, and a little more. */
export function seasonGoalAmounts(
	totals: SeasonGoalAmounts,
	days: number,
	seasonDays: number
): SeasonGoalAmounts {
	const out: SeasonGoalAmounts = { healing: 0, kills: 0, rounds: 0 };
	for (const { id, least } of SEASON_GOAL_TRACKS) {
		const wanted = (totals[id] / days) * seasonDays * SEASON_GOAL_GROWTH;
		out[id] = wanted > least ? roundGoal(wanted) : least;
	}
	return out;
}

/**
 * The season meter: the average of the tracks, where a track counts up to its
 * own goal. So 100% means that every track is done.
 */
export function seasonGoalPercent(
	totals: SeasonGoalAmounts,
	goals: SeasonGoalAmounts
): number {
	const shares = SEASON_GOAL_TRACK_IDS.map((id) =>
		goals[id] > 0 ? Math.min(1, totals[id] / goals[id]) : 0
	);
	const sum = shares.reduce((a, b) => a + b, 0);
	return sum >= shares.length ? 100 : (sum / shares.length) * 100;
}
