/**
 * Class contract ranks (S Class to 100 Year Contract): the hardest contracts,
 * one ladder climbed in order. Each rank asks for a player level and a number
 * of finished contracts of the rank below (S Class: finished market contracts),
 * and gives a long default time limit. Staff tune the numbers in the admin
 * console (`ContractRankRule`); these are the defaults. Shared by the server
 * (accept gate, offers) and the site (labels, lock reasons, admin form).
 */
import { CLASS_TIERS, type ClassTier, DAY, SECOND } from "./contract-time";

export { CLASS_TIERS, type ClassTier } from "./contract-time";

/** What the rank below is called in a requirement: market contracts for S. */
export type RankPrior = ClassTier | "job";

export interface RankRule {
	/** Finished contracts of the rank below needed to take this rank. */
	clears: number;
	/** Player level needed (a contract's own level gate can only raise it). */
	minLevel: number;
	/** Default time limit for contracts of this rank without their own. */
	timeLimitDays: number;
}

export type RankRules = Record<ClassTier, RankRule>;

export const RANK_NAMES: Record<ClassTier, { name: string; stamp: string }> = {
	grand: { name: "Grand Contract", stamp: "GQ" },
	s: { name: "S Class", stamp: "S" },
	ss: { name: "SS Class", stamp: "SS" },
	sss: { name: "SSS Class", stamp: "SSS" },
	year10: { name: "10 Year Contract", stamp: "10Y" },
	year100: { name: "100 Year Contract", stamp: "100Y" },
};

/** Default ladder: each rank about twice the effort of the one below. */
export const RANK_DEFAULTS: RankRules = {
	grand: { clears: 2, minLevel: 65, timeLimitDays: 30 },
	s: { clears: 10, minLevel: 25, timeLimitDays: 7 },
	ss: { clears: 3, minLevel: 35, timeLimitDays: 10 },
	sss: { clears: 3, minLevel: 50, timeLimitDays: 14 },
	year10: { clears: 1, minLevel: 80, timeLimitDays: 60 },
	year100: { clears: 1, minLevel: 100, timeLimitDays: 120 },
};

/** Limits of the admin form and the server's validation. */
export const RANK_LIMITS = {
	clears: { max: 100, min: 0 },
	minLevel: { max: 1000, min: 0 },
	timeLimitDays: { max: 365, min: 1 },
} as const;

export const rankIndex = (tier: ClassTier): number => CLASS_TIERS.indexOf(tier);

/** The rank a player must clear first (S Class: market contracts). */
export function rankPrior(tier: ClassTier): RankPrior {
	const i = rankIndex(tier);
	return i <= 0 ? "job" : (CLASS_TIERS[i - 1] ?? "job");
}

export const priorName = (prior: RankPrior): string =>
	prior === "job" ? "market" : RANK_NAMES[prior].name;

/** "market contract", "S Class contract", but "Grand Contract" on its own. */
export const priorContract = (prior: RankPrior): string => {
	const name = priorName(prior);
	return name.endsWith("Contract") ? name : `${name} contract`;
};

/** "a market contract", "an S Class contract" (S is said "ess"). */
export const aPriorContract = (prior: RankPrior): string => {
	const text = priorContract(prior);
	return `${text.startsWith("S") ? "an" : "a"} ${text}`;
};

export const rankTimeLimitSeconds = (rule: RankRule): number =>
	(rule.timeLimitDays * DAY) / SECOND;

/** Finished contracts of a player, per rank and for market contracts. */
export type RankClears = Record<RankPrior, number>;

export const noClears = (): RankClears => ({
	grand: 0,
	job: 0,
	s: 0,
	ss: 0,
	sss: 0,
	year10: 0,
	year100: 0,
});

export interface RankCheckInput {
	clears: RankClears;
	/** The contract's own level gate (0: none). */
	contractMinLevel?: number;
	level: number;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * What every player needs to take a contract of `tier`, for screens that do
 * not know the player (the in-game offer details): "Level 50 and 3 finished
 * SS Class contracts".
 */
export function rankRequirement(
	tier: ClassTier,
	rule: RankRule,
	contractMinLevel = 0
): string {
	const level = Math.max(rule.minLevel, contractMinLevel);
	const parts = [
		...(level > 0 ? [`Level ${level}`] : []),
		...(rule.clears > 0
			? [plural(rule.clears, `finished ${priorContract(rankPrior(tier))}`)]
			: []),
	];
	return parts.length > 0 ? parts.join(" and ") : "Open to everyone";
}

/**
 * Why a player cannot take a contract of `tier` yet, or null when they can.
 * Level first, then clears of the rank below, both with the player's count.
 */
export function rankLockReason(
	tier: ClassTier,
	rule: RankRule,
	input: RankCheckInput
): string | null {
	const needLevel = Math.max(rule.minLevel, input.contractMinLevel ?? 0);
	if (input.level < needLevel) {
		return `Needs level ${needLevel}. You are level ${input.level}.`;
	}
	const prior = rankPrior(tier);
	const have = input.clears[prior] ?? 0;
	if (have < rule.clears) {
		return `Finish ${plural(rule.clears, priorContract(prior))} first. You have ${have}.`;
	}
	return null;
}

/** One thing a locked contract asks for, with how far the player is. */
export interface RankNeed {
	/** A player level, or finished contracts of a rank (`job`: market). */
	by: RankPrior | "level";
	have: number;
	need: number;
}

/**
 * Everything a contract of `tier` asks for, in the order `rankLockReason`
 * checks it: also what the player has already, so a card can tick it off.
 */
export function rankNeeds(
	tier: ClassTier,
	rule: RankRule,
	input: RankCheckInput
): RankNeed[] {
	const prior = rankPrior(tier);
	const all: RankNeed[] = [
		{
			by: "level",
			have: input.level,
			need: Math.max(rule.minLevel, input.contractMinLevel ?? 0),
		},
		{ by: prior, have: input.clears[prior] ?? 0, need: rule.clears },
	];
	return all.filter((n) => n.need > 0);
}

/** "Reach level 35", "Finish 3 S Class contracts". */
export const needText = ({ by, need }: RankNeed): string =>
	by === "level"
		? `Reach level ${need}`
		: `Finish ${plural(need, priorContract(by))}`;

/** The highest rank the player has finished at least once, or null. */
export function highestRank(clears: RankClears): ClassTier | null {
	for (let i = CLASS_TIERS.length - 1; i >= 0; i -= 1) {
		const tier = CLASS_TIERS[i];
		if (tier && clears[tier] > 0) {
			return tier;
		}
	}
	return null;
}
