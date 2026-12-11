/**
 * Level badges: which badge a career level or a season level shows. Pure
 * functions, shared by the badge drawings (level-badge.tsx) and tests.
 *
 * Career levels follow the game's level-up tiers (game/.../titan-economy/
 * levelup.sp, LevelUp_Tier): a new grade every 25 levels, six grades per
 * tier, tier I from level 1 and tiers II to VIII 150 levels each from 151;
 * from 1201 a prestige step every 100 levels, five metals of five stars,
 * the last (Diamond, five stars) from 3601 with no end.
 *
 * Season levels have no cap (game-contract season.ts). The rim changes at the
 * season milestones 5, 15, 30 and 50; past 50 every 50 levels is a season
 * prestige star, five at most.
 */

export const GRADES = [
	"Civilian",
	"Freelance",
	"Mercenary",
	"Commando",
	"Assassin",
	"Elite",
] as const;
export type Grade = (typeof GRADES)[number];

export const METALS = [
	"Bronze",
	"Silver",
	"Gold",
	"Platinum",
	"Diamond",
] as const;
export type Metal = (typeof METALS)[number];

const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"] as const;

export type CareerRank =
	| { kind: "grade"; grade: number; tier: number }
	| { kind: "prestige"; metal: number; stars: number; top: boolean };

/** First level of the prestige steps. */
export const PRESTIGE_FROM = 1201;
/** Last prestige step: Diamond with five stars. */
export const PRESTIGE_STEPS = 25;

const clampLevel = (level: number): number =>
	Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;

/** The career badge of a level. */
export function careerRank(level: number): CareerRank {
	const n = clampLevel(level);
	if (n >= PRESTIGE_FROM) {
		const step = Math.min(
			PRESTIGE_STEPS - 1,
			Math.floor((n - PRESTIGE_FROM) / 100)
		);
		return {
			kind: "prestige",
			metal: Math.floor(step / 5),
			stars: (step % 5) + 1,
			top: step === PRESTIGE_STEPS - 1,
		};
	}
	if (n <= 150) {
		return { grade: Math.floor((n - 1) / 25), kind: "grade", tier: 1 };
	}
	return {
		grade: Math.floor(((n - 151) % 150) / 25),
		kind: "grade",
		tier: 2 + Math.floor((n - 151) / 150),
	};
}

/** "Assassin VI", "Silver ★★★". */
export function careerRankName(rank: CareerRank): string {
	if (rank.kind === "prestige") {
		return `${METALS[rank.metal]} ${"★".repeat(rank.stars)}`;
	}
	return `${GRADES[rank.grade]} ${NUMERALS[rank.tier - 1]}`;
}

export const tierNumeral = (tier: number): string =>
	NUMERALS[Math.min(NUMERALS.length, Math.max(1, tier)) - 1] ?? "I";

export type SeasonRim = "plain" | "bronze" | "silver" | "gold" | "spectrum";

/** Season milestones where the rim changes. */
export const SEASON_RIMS: readonly [number, SeasonRim][] = [
	[50, "spectrum"],
	[30, "gold"],
	[15, "silver"],
	[5, "bronze"],
];

export interface SeasonRank {
	rim: SeasonRim;
	/** Season prestige: one star per 50 levels past 50, five at most. */
	stars: number;
}

export function seasonRank(level: number): SeasonRank {
	const n = clampLevel(level);
	const rim = SEASON_RIMS.find(([from]) => n >= from)?.[1] ?? "plain";
	return {
		rim,
		stars: n >= 100 ? Math.min(5, Math.floor((n - 50) / 50)) : 0,
	};
}

const RIM_NAME: Record<SeasonRim, string> = {
	bronze: "Bronze",
	gold: "Gold",
	plain: "",
	silver: "Silver",
	spectrum: "Spectrum",
};

/** "Season level 37, Gold rim", for labels and tooltips. */
export function seasonLabel(level: number): string {
	const n = clampLevel(level);
	const { rim, stars } = seasonRank(n);
	const parts = [`Season level ${n}`];
	if (rim !== "plain") {
		parts.push(`${RIM_NAME[rim]} rim`);
	}
	if (stars > 0) {
		parts.push(`${"★".repeat(stars)} season prestige`);
	}
	return parts.join(", ");
}

/** "Level 812, Assassin VI". */
export const careerLabel = (level: number): string =>
	`Level ${clampLevel(level)}, ${careerRankName(careerRank(level))}`;

/*
 * Collector levels, for items (the collection book) and trading cards. Points:
 * one per unique item or card owned, plus a bonus per finished section or
 * series. Level n needs 5 n (n - 1) / 2 points (0, 5, 15, 30, ... 225 at 10),
 * so early levels come fast and there is no cap. Every five levels is a new
 * rank; owning everything there is to own makes you a Completionist.
 */

export type CollectorKind = "items" | "cards";

export const COLLECTOR_RANKS = [
	"Rookie",
	"Picker",
	"Hoarder",
	"Collector",
	"Curator",
	"Archivist",
] as const;

/** Bonus points for a finished collection section or card series. */
export const COLLECTOR_SET_BONUS: Record<CollectorKind, number> = {
	cards: 20,
	items: 25,
};

export interface CollectorSet {
	owned: number;
	total: number;
}

export interface CollectorProgress {
	/** Everything owned: every set finished. */
	complete: boolean;
	/** Points toward the next level, and the points that level needs. */
	into: number;
	level: number;
	need: number;
	points: number;
	rank: number;
	setsDone: number;
	unique: number;
}

/** Points needed to reach `level`. */
export const collectorPointsFor = (level: number): number =>
	(5 * level * (level - 1)) / 2;

export function collectorLevelFromPoints(points: number): number {
	const p = Math.max(0, Math.floor(points));
	// Solve 5 n (n - 1) / 2 <= p for the largest whole n.
	let n = Math.max(1, Math.floor((1 + Math.sqrt(1 + (8 * p) / 5)) / 2));
	while (collectorPointsFor(n + 1) <= p) {
		n += 1;
	}
	while (n > 1 && collectorPointsFor(n) > p) {
		n -= 1;
	}
	return n;
}

/** Collector progress from what a player owns, set by set. */
export function collectorProgress(
	kind: CollectorKind,
	sets: readonly CollectorSet[]
): CollectorProgress {
	const real = sets.filter((s) => s.total > 0);
	const unique = real.reduce((sum, s) => sum + Math.min(s.owned, s.total), 0);
	const setsDone = real.filter((s) => s.owned >= s.total).length;
	const points = unique + setsDone * COLLECTOR_SET_BONUS[kind];
	const level = collectorLevelFromPoints(points);
	const base = collectorPointsFor(level);
	return {
		complete: real.length > 0 && setsDone === real.length,
		into: points - base,
		level,
		need: collectorPointsFor(level + 1) - base,
		points,
		rank: Math.min(COLLECTOR_RANKS.length - 1, Math.floor(level / 5)),
		setsDone,
		unique,
	};
}

/** "Item collector level 12, Hoarder". */
export function collectorLabel(kind: CollectorKind, level: number): string {
	const n = Math.max(1, Math.floor(level) || 1);
	const rank =
		COLLECTOR_RANKS[Math.min(COLLECTOR_RANKS.length - 1, Math.floor(n / 5))];
	return `${kind === "items" ? "Item" : "Card"} collector level ${n}, ${rank}`;
}
