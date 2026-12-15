// Reward tables of Daily Games. All numbers are proposals for the owner.
// Every play pays something: there is no losing result, nothing is staked
// and nothing here can be bought. The target is about 25 to 35 gems a coin.
import { plainText } from "@hype/contracts/colour-codes";
import { formatNumber } from "@/lib/format";
import type { GameId, Reward, RewardItem } from "../types";
import { oneIn, type Rng, randInt } from "./rng";

export interface RewardTier {
	/** Smallest and largest gem payout, both included. */
	gems: [min: number, max: number];
	/** The result that earns this tier, as the player reads it. */
	label: string;
	xp: number;
}

/** Indexed by the game's outcome (see each game's `view…`). */
export const REWARD_TIERS: Record<GameId, readonly RewardTier[]> = {
	"locker-match": [
		{ gems: [5, 7], label: "No pair", xp: 10 },
		{ gems: [8, 10], label: "1 pair", xp: 20 },
		{ gems: [13, 17], label: "2 pairs", xp: 40 },
		{ gems: [20, 24], label: "3 pairs", xp: 60 },
		{ gems: [30, 36], label: "All 4 pairs", xp: 120 },
	],
	"payload-push": [
		{ gems: [5, 7], label: "Stopped at the start", xp: 10 },
		{ gems: [9, 11], label: "1 checkpoint", xp: 20 },
		{ gems: [14, 18], label: "2 checkpoints", xp: 40 },
		{ gems: [22, 26], label: "3 checkpoints", xp: 60 },
		{ gems: [32, 40], label: "4 checkpoints", xp: 100 },
		{ gems: [54, 66], label: "End of the line", xp: 200 },
	],
	"supply-drop": [
		{ gems: [8, 12], label: "Small haul", xp: 20 },
		{ gems: [18, 26], label: "Good haul", xp: 50 },
		{ gems: [40, 56], label: "Big haul", xp: 120 },
	],
};

/** On top of the tier, every play rolls for these: once in N plays. */
export const BONUS_ONE_IN = { cosmetic: 200, expPack: 25 } as const;

/** What the 7th stamp of a week pays. */
export const WEEKLY_BONUS = { cosmeticOneIn: 20, gems: 150, xp: 500 } as const;

/** The items the rolls can give. The server owns this list. */
export interface RewardPool {
	cosmetics: RewardItem[];
	expPack: RewardItem;
}

export const tierFor = (game: GameId, outcome: number): RewardTier => {
	const tiers = REWARD_TIERS[game];
	const index = Math.max(0, Math.min(tiers.length - 1, Math.trunc(outcome)));
	return tiers[index] as RewardTier;
};

function rollCosmetic(rng: Rng, pool: RewardPool, n: number): Reward[] {
	if (pool.cosmetics.length === 0 || !oneIn(rng, n)) {
		return [];
	}
	const item = pool.cosmetics[randInt(rng, 0, pool.cosmetics.length - 1)];
	return item ? [{ item, kind: "item" }] : [];
}

/** The payout of one finished play. Gems first, then XP, then any item. */
export function rollRewards(
	game: GameId,
	outcome: number,
	rng: Rng,
	pool: RewardPool
): Reward[] {
	const tier = tierFor(game, outcome);
	const rewards: Reward[] = [
		{ amount: randInt(rng, tier.gems[0], tier.gems[1]), kind: "gems" },
		{ amount: tier.xp, kind: "xp" },
	];
	if (oneIn(rng, BONUS_ONE_IN.expPack)) {
		rewards.push({ item: pool.expPack, kind: "item" });
	}
	rewards.push(...rollCosmetic(rng, pool, BONUS_ONE_IN.cosmetic));
	return rewards;
}

/** The fixed part of the weekly bonus (shown on the week card). */
export const weeklyBonusBase = (pool: RewardPool): Reward[] => [
	{ amount: WEEKLY_BONUS.gems, kind: "gems" },
	{ amount: WEEKLY_BONUS.xp, kind: "xp" },
	{ item: pool.expPack, kind: "item" },
];

export const rollWeeklyBonus = (rng: Rng, pool: RewardPool): Reward[] => [
	...weeklyBonusBase(pool),
	...rollCosmetic(rng, pool, WEEKLY_BONUS.cosmeticOneIn),
];

/** Adds a payout to the balances (items go to the inventory, not here). */
export function addToBalances(
	balances: { gems: number; xp: number },
	rewards: readonly Reward[]
): { gems: number; xp: number } {
	const next = { ...balances };
	for (const reward of rewards) {
		if (reward.kind === "gems") {
			next.gems += reward.amount;
		} else if (reward.kind === "xp") {
			next.xp += reward.amount;
		}
	}
	return next;
}

/** "22 gems, 50 XP, EXP Pack (Small)": a payout in one line. */
export const describeRewards = (rewards: readonly Reward[]): string =>
	rewards
		.map((reward) => {
			if (reward.kind === "item") {
				return plainText(reward.item.name);
			}
			return reward.kind === "gems"
				? `${formatNumber(reward.amount)} ${reward.amount === 1 ? "gem" : "gems"}`
				: `${formatNumber(reward.amount)} XP`;
		})
		.join(", ");
