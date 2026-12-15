import {
	COLLECTOR_RANKS,
	type CollectorKind,
} from "@hype/contracts/collector-levels";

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

import { formatNumberFull } from "@/lib/format";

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
	const parts = [`Season level ${formatNumberFull(n)}`];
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
	`Level ${formatNumberFull(clampLevel(level))}, ${careerRankName(careerRank(level))}`;

/*
 * Collector levels (items and trading cards): the maths live in
 * @hype/contracts/collector-levels, one copy for the server's level read and
 * these badges.
 */
export {
	COLLECTOR_RANKS,
	COLLECTOR_SET_BONUS,
	type CollectorKind,
	type CollectorLevel,
	type CollectorProgress,
	type CollectorSet,
	collectorLevel,
	collectorLevelFromPoints,
	collectorPointsFor,
	collectorProgress,
} from "@hype/contracts/collector-levels";

/** "Item collector level 12, Hoarder". */
export function collectorLabel(kind: CollectorKind, level: number): string {
	const n = Math.max(1, Math.floor(level) || 1);
	const rank =
		COLLECTOR_RANKS[Math.min(COLLECTOR_RANKS.length - 1, Math.floor(n / 5))];
	return `${kind === "items" ? "Item" : "Card"} collector level ${formatNumberFull(n)}, ${rank}`;
}
