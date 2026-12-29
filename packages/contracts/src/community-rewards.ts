/**
 * Community contract rewards by place (#1406): when a week whose goal was met
 * ends, everyone who helped is paid once by their place among the helpers.
 * The tiers below are the only copy: the server pays from them, and the site,
 * the launcher feed, the posts and the docs show them. Import free apart from
 * the season tiers' words, so a client component can use it.
 *
 * The Legendary chest in every tier is paid the moment the goal is met; the
 * rest of a place's reward when the week ends, since places change until then.
 */
import {
	chestText,
	placeText,
	SEASON_CHEST_TIERS,
	type SeasonChestTier,
	type SeasonPayoutSkip,
} from "./season-rewards";

/** The places that get more than the chest everyone gets (ties share one). */
export const COMMUNITY_REWARD_TOP = 100;

/**
 * The gem budget of one week at x1: a full top 100 pays at most this many
 * gems. The tiers are checked against it in the tests; raise both together.
 */
export const COMMUNITY_REWARD_GEM_BUDGET = 9300;

/** What everyone who helps gets once the goal is met. */
export const COMMUNITY_GOAL_REWARD = "Legendary chest";

/** Chests of one tier. */
export interface CommunityChests {
	count: number;
	tier: SeasonChestTier;
}

/** Chests and gems: a tier's reward, or the part of it still owed. */
export interface CommunityReward {
	chests: readonly CommunityChests[];
	gems: number;
}

/** The reward behind COMMUNITY_GOAL_REWARD. */
export const COMMUNITY_GOAL: CommunityReward = {
	chests: [{ count: 1, tier: "legendary" }],
	gems: 0,
};

/**
 * The reward multiplier of a week (#148), rolled once when the week starts and
 * stored on it. Staff set the range it is rolled from; it moves in halves.
 */
export const COMMUNITY_MULTIPLIER_STEP = 0.5;
/** The highest multiplier staff can allow. */
export const COMMUNITY_MULTIPLIER_LIMIT = 3;
export const DEFAULT_COMMUNITY_MULTIPLIER_MIN = 1;
export const DEFAULT_COMMUNITY_MULTIPLIER_MAX = 1.5;

/** The multiplier stored on a week; x1 for a week from before there was one. */
export const communityMultiplier = (stored: unknown): number =>
	typeof stored === "number" && Number.isFinite(stored) && stored > 1
		? stored
		: 1;

/** What half a chest is paid as: one chest a tier lower. */
const HALF_CHEST: Record<SeasonChestTier, SeasonChestTier> = {
	epic: "rare",
	legendary: "epic",
	rare: "uncommon",
	uncommon: "uncommon",
};

/**
 * A reward times the week's multiplier. Every chest counts by the whole part,
 * and for the half on top it adds one chest a tier lower, so no part of a
 * chest is lost. Chest by chest, so what is paid when the goal is met and
 * what is paid when the week ends always add up to the whole.
 */
export function multiplyCommunityReward(
	reward: CommunityReward,
	multiplier: number
): CommunityReward {
	const whole = Math.floor(multiplier);
	const counts = new Map<SeasonChestTier, number>();
	const add = (tier: SeasonChestTier, count: number) =>
		counts.set(tier, (counts.get(tier) ?? 0) + count);
	for (const { count, tier } of reward.chests) {
		add(tier, count * whole);
		if (multiplier > whole) {
			add(HALF_CHEST[tier], count);
		}
	}
	const chests = SEASON_CHEST_TIERS.flatMap((tier) => {
		const count = counts.get(tier) ?? 0;
		return count > 0 ? [{ count, tier }] : [];
	});
	return { chests, gems: Math.ceil(reward.gems * multiplier) };
}

export interface CommunityRewardTier extends CommunityReward {
	/** First place of the tier. */
	from: number;
	/** Last place of the tier (inclusive); null: every place after `from`. */
	to: number | null;
}

/** Why a place is not paid (same as the season payout). */
export type CommunityRewardSkip = SeasonPayoutSkip;

const BEST: CommunityRewardTier = {
	chests: [{ count: 3, tier: "legendary" }],
	from: 1,
	gems: 1000,
	to: 3,
};

/** Best first. Every place from 1 on is in exactly one tier. */
export const COMMUNITY_REWARD_TIERS: readonly CommunityRewardTier[] = [
	BEST,
	{
		chests: [{ count: 2, tier: "legendary" }],
		from: 4,
		gems: 400,
		to: 10,
	},
	{
		chests: [{ count: 2, tier: "legendary" }],
		from: 11,
		gems: 150,
		to: 25,
	},
	{
		chests: [
			{ count: 1, tier: "legendary" },
			{ count: 1, tier: "epic" },
		],
		from: 26,
		gems: 50,
		to: 50,
	},
	{
		chests: [
			{ count: 1, tier: "legendary" },
			{ count: 1, tier: "rare" },
		],
		from: 51,
		gems: 0,
		to: COMMUNITY_REWARD_TOP,
	},
	{
		chests: [{ count: 1, tier: "legendary" }],
		from: COMMUNITY_REWARD_TOP + 1,
		gems: 0,
		to: null,
	},
];

/** Give rows with points their place: ties share one, the next is skipped. */
export function rankByPoints<T extends { points: number }>(
	rows: readonly T[]
): (T & { rank: number })[] {
	const sorted = [...rows].sort((a, b) => b.points - a.points);
	let rank = 0;
	return sorted.map((row, i) => {
		if (i === 0 || row.points !== sorted[i - 1]?.points) {
			rank = i + 1;
		}
		return { ...row, rank };
	});
}

/** The tier of a place, or null for no place. */
export function communityRewardTier(rank: number): CommunityRewardTier | null {
	if (!Number.isInteger(rank) || rank < 1) {
		return null;
	}
	return (
		COMMUNITY_REWARD_TIERS.find(
			(t) => rank >= t.from && (t.to === null || rank <= t.to)
		) ?? null
	);
}

/** "3 Legendary chests and 1,000 gems", "1 Legendary chest and 1 Rare chest". */
export function communityRewardText(reward: CommunityReward): string {
	const parts = reward.chests.filter((c) => c.count > 0).map(chestText);
	if (reward.gems > 0) {
		parts.push(`${reward.gems.toLocaleString("en-US")} gems`);
	}
	return parts.length < 2
		? (parts[0] ?? "")
		: `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** "#1 to #3", "#101 and below". */
export const communityPlacesText = (
	tier: Pick<CommunityRewardTier, "from" | "to">
): string =>
	tier.to === null
		? `${placeText(tier.from)} and below`
		: `${placeText(tier.from)} to ${placeText(tier.to)}`;

/** What a place earns in words, or null for no place. */
export function communityPlaceReward(
	rank: number | null,
	multiplier = 1
): string | null {
	const tier = rank === null ? null : communityRewardTier(rank);
	return tier
		? communityRewardText(multiplyCommunityReward(tier, multiplier))
		: null;
}

/**
 * What everyone who helps gets, for a sentence: "a Legendary chest", or
 * "1 Legendary chest and 1 Epic chest" in a week that pays x1.5.
 */
export const communityGoalText = (multiplier = 1): string =>
	multiplier > 1
		? communityRewardText(multiplyCommunityReward(COMMUNITY_GOAL, multiplier))
		: `a ${COMMUNITY_GOAL_REWARD}`;

/** "Rewards x1.5", or null in a week that pays x1. */
export const communityMultiplierText = (multiplier: number): string | null =>
	multiplier > 1 ? `Rewards x${multiplier}` : null;

/**
 * What is still owed for a tier when the week ends: all of it, or all but the
 * one Legendary chest that came when the goal was met.
 */
export function communityRewardOwed(
	tier: CommunityReward,
	goalChestPaid: boolean
): CommunityReward {
	const chests = tier.chests
		.map((c) =>
			goalChestPaid && c.tier === "legendary"
				? { ...c, count: c.count - 1 }
				: { ...c }
		)
		.filter((c) => c.count > 0);
	return { chests, gems: tier.gems };
}

/** The one line on the better places, for cards, messages and posts. */
export const communityTopText = (multiplier = 1): string =>
	`Places 1 to ${COMMUNITY_REWARD_TOP} get more when the week ends, up to ${communityRewardText(multiplyCommunityReward(BEST, multiplier))}.`;
