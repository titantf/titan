/*
 * The medal families added in titan#769: contributor and donor levels, years
 * with Titan, the Smissmas advent and Secret Santa medals, challenge sets and
 * contract ranks. One drawing per medal, in the 64 x 84 box of the legacy
 * medal (ribbon on top, a 22-unit disc at 32, 60). The site draws it in 2D
 * (family-medal-art.tsx) and the 3D generator (titan-450 gen/families.mjs)
 * strikes the same paths into the GLBs in /badges-3d/v1, so both always match.
 *
 * Pure data: the generator loads this file and medal-kit-shapes.ts with
 * Node's type stripping, so keep to erasable TypeScript (no enums, no
 * namespaces) and import nothing else.
 *
 *   contributor:<1-5>   donor:<1-6>   years:<1, 3, 5, 7, 10>
 *   smissmas:<1, 12, 25>   secret-santa:<joined|gave|opened>
 *   challenges:<1, 5, 10, 25, 50>   contracts:<s|ss|sss|grand|year10|year100>
 *   card-set:<series 1-6>-<level 1-5> (titan#207)
 */

import {
	BLUE,
	C,
	CARD_COLOURS,
	CARD_FAN,
	CARD_MARKS,
	CRANBERRY,
	cog,
	disc,
	HEART,
	HEART_SHINE,
	KIT_CY,
	KIT_R,
	type KitMetal,
	type KitPart,
	type KitText,
	NAVY,
	n2,
	PINE,
	PRESENT,
	ROMAN,
	rosette,
	SANTA,
	SLATE,
	scallop,
	snowflake,
	stripes,
	TICK,
	tierBars,
	top,
	under,
	wrench,
	XMAS,
} from "./medal-kit-shapes";

export type KitFamily =
	| "contributor"
	| "donor"
	| "years"
	| "smissmas"
	| "secret-santa"
	| "challenges"
	| "contracts"
	| "card-set";

export interface KitMedal {
	emblem: KitPart[];
	/** Enamel field: centre, edge. */
	enamel: [string, string];
	family: KitFamily;
	/** Model file name, no folder or extension. */
	file: string;
	/** Rainbow crystals set into the rim, as on the top prestige medals. */
	gems: boolean;
	key: string;
	laurel: boolean;
	metal: KitMetal;
	name: string;
	/** Where the site draws a number on it (the year, years served). */
	number: { scale: number; x: number; y: number } | null;
	/** Stripes across the ribbon, left to right: colour, share of the width. */
	ribbon: [string, number][];
	rim: string;
	snow: boolean;
	text: KitText | null;
	tier: number;
}

/* --------------------------------- families -------------------------------- */

/** Contributor levels: commits to titantf repos, or pull requests if more. */
export const CONTRIBUTOR_COMMITS = [1, 10, 50, 150, 500] as const;
/** Donor levels: lifetime total in US cents. */
export const DONOR_CENTS = [500, 2500, 5000, 10_000, 25_000, 50_000] as const;
/** Years with Titan: the year each model starts at (the site draws the count). */
export const YEAR_STEPS = [1, 3, 5, 7, 10] as const;
/** Smissmas advent doors opened in one year. */
export const ADVENT_STEPS = [1, 12, 25] as const;
export const SANTA_STEPS = ["joined", "gave", "opened"] as const;
/** Challenge sets finished. */
export const CHALLENGE_SETS = [1, 5, 10, 25, 50] as const;
export const CONTRACT_RANKS = [
	"s",
	"ss",
	"sss",
	"grand",
	"year10",
	"year100",
] as const;

/** Trading card series, by id, as their badges are named. */
export const CARD_SETS: Record<number, string> = {
	1: "The Nine",
	2: "Titan Maps",
	3: "The Legends",
	4: "Titan EX",
	5: "Return of the Legends",
	6: "Machine Attacks",
};
/** Sets of one series crafted: a level each. */
export const CARD_SET_LEVELS = [1, 2, 3, 4, 5] as const;

export type SantaStep = (typeof SANTA_STEPS)[number];
export type ContractRank = (typeof CONTRACT_RANKS)[number];

const LADDER5: KitMetal[] = ["steel", "silver", "gold", "platinum", "diamond"];
const LADDER6: KitMetal[] = [
	"steel",
	"silver",
	"gold",
	"platinum",
	"diamond",
	"titan",
];

function contributor(tier: number): KitMedal {
	return {
		emblem: [{ d: wrench(32, 58, 0.86), evenodd: true, paint: "metal" }],
		enamel: NAVY,
		family: "contributor",
		file: `contributor-${tier}`,
		gems: top(tier, 5),
		key: `contributor:${tier}`,
		laurel: tier >= 4,
		metal: LADDER5[tier - 1] as KitMetal,
		name: `Contributor ${ROMAN[tier - 1]}`,
		number: null,
		ribbon: tierBars(C.navy, C.titan, tier),
		rim: cog(18),
		snow: false,
		text: under(ROMAN[tier - 1] as string),
		tier,
	};
}

function donor(tier: number): KitMedal {
	return {
		emblem: [
			{ d: HEART, paint: C.red },
			{ d: HEART_SHINE, paint: "oklch(0.8 0.08 20)" },
		],
		enamel: NAVY,
		family: "donor",
		file: `donor-${tier}`,
		gems: top(tier, 6),
		key: `donor:${tier}`,
		laurel: tier >= 5,
		metal: LADDER6[tier - 1] as KitMetal,
		name: `Donor ${ROMAN[tier - 1]}`,
		number: null,
		ribbon: tierBars(C.white, C.red, tier),
		rim: scallop(24),
		snow: false,
		text: under(ROMAN[tier - 1] as string),
		tier,
	};
}

function years(from: number, tier: number): KitMedal {
	return {
		emblem: [],
		enamel: BLUE,
		family: "years",
		file: `years-${from}`,
		gems: top(tier, 5),
		key: `years:${from}`,
		laurel: tier >= 3,
		metal: LADDER5[tier - 1] as KitMetal,
		name: from === 1 ? "1 Year with Titan" : `${from} Years with Titan`,
		number: { scale: 0.92, x: 32, y: 67 },
		ribbon: stripes([
			[C.navy, 5],
			[C.white, 1],
			[C.titan, 6],
			[C.white, 1],
			[C.navy, 5],
		]),
		rim: cog(30, KIT_R, KIT_R - 1.3),
		snow: false,
		text: { size: 4.6, spacing: 0.7, value: "TITAN", y: 50.6 },
		tier,
	};
}

const ADVENT_NAMES: Record<number, string> = {
	1: "First Door",
	12: "Twelve Doors",
	25: "Every Door",
};

function smissmas(doors: number, tier: number): KitMedal {
	return {
		emblem: [{ d: snowflake(32, 56.5, 10), paint: "metal", stroke: 1.9 }],
		enamel: PINE,
		family: "smissmas",
		file: `smissmas-${doors}`,
		gems: top(tier, 3),
		key: `smissmas:${doors}`,
		laurel: false,
		metal: (["silver", "gold", "diamond"] as KitMetal[])[tier - 1] as KitMetal,
		name: ADVENT_NAMES[doors] as string,
		number: { scale: 0.6, x: 32, y: 74.4 },
		ribbon: XMAS,
		rim: scallop(20),
		snow: true,
		text: null,
		tier,
	};
}

const SANTA_NAMES: Record<SantaStep, string> = {
	gave: "Gift Giver",
	joined: "Secret Santa",
	opened: "Gift Opened",
};

function secretSanta(step: SantaStep, tier: number): KitMedal {
	return {
		emblem: PRESENT,
		enamel: CRANBERRY,
		family: "secret-santa",
		file: `secret-santa-${step}`,
		gems: false,
		key: `secret-santa:${step}`,
		laurel: step === "gave",
		metal: (["silver", "gold", "platinum"] as KitMetal[])[tier - 1] as KitMetal,
		name: SANTA_NAMES[step],
		number: { scale: 0.6, x: 32, y: 74.4 },
		ribbon: SANTA,
		rim: disc(),
		snow: true,
		text: null,
		tier,
	};
}

function challenges(sets: number, tier: number): KitMedal {
	return {
		emblem: [{ d: TICK, paint: "metal", stroke: 3.6 }],
		enamel: SLATE,
		family: "challenges",
		file: `challenges-${sets}`,
		gems: top(tier, 5),
		key: `challenges:${sets}`,
		laurel: tier >= 4,
		metal: LADDER5[tier - 1] as KitMetal,
		name: sets === 1 ? "First Set" : `${sets} Sets`,
		number: null,
		ribbon: stripes([
			[C.blu, 6],
			[C.white, 1.2],
			[C.navy, 5],
			[C.white, 1.2],
			[C.blu, 6],
		]),
		rim: rosette(16),
		snow: false,
		text: under(String(sets)),
		tier,
	};
}

export const CONTRACT_STAMPS: Record<ContractRank, string> = {
	grand: "GQ",
	s: "S",
	ss: "SS",
	sss: "SSS",
	year10: "10Y",
	year100: "100Y",
};
const CONTRACT_NAMES: Record<ContractRank, string> = {
	grand: "Grand Contract",
	s: "S Class",
	ss: "SS Class",
	sss: "SSS Class",
	year10: "10 Year Contract",
	year100: "100 Year Contract",
};
const STAMP_SIZE: Record<number, number> = { 1: 19, 2: 15, 3: 11.5, 4: 9 };

function contracts(rank: ContractRank, tier: number): KitMedal {
	const stamp = CONTRACT_STAMPS[rank];
	const size = STAMP_SIZE[stamp.length] ?? 9;
	return {
		emblem: [],
		enamel: SLATE,
		family: "contracts",
		file: `contracts-${rank}`,
		gems: top(tier, 6),
		key: `contracts:${rank}`,
		laurel: false,
		metal: LADDER6[tier - 1] as KitMetal,
		name: CONTRACT_NAMES[rank],
		number: null,
		ribbon: stripes([
			[C.red, 5],
			[C.cream, 1],
			[C.navy, 6],
			[C.cream, 1],
			[C.blu, 5],
		]),
		rim: scallop(12, KIT_R, KIT_R - 2.4),
		snow: false,
		// Optical centre: the cap height is about 0.72 of the size.
		text: {
			size,
			spacing: stamp.length > 2 ? -0.2 : 0,
			value: stamp,
			y: n2(KIT_CY + size * 0.36),
		},
		tier,
	};
}

function cardSet(series: number, tier: number): KitMedal {
	const { enamel, ink } = CARD_COLOURS[series] as (typeof CARD_COLOURS)[number];
	return {
		emblem: [
			...CARD_FAN,
			{ d: CARD_MARKS[series] as string, evenodd: true, paint: ink },
		],
		enamel,
		family: "card-set",
		file: `card-set-${series}-${tier}`,
		gems: top(tier, 5),
		key: `card-set:${series}-${tier}`,
		laurel: tier >= 4,
		metal: LADDER5[tier - 1] as KitMetal,
		name: `${CARD_SETS[series]} Set ${ROMAN[tier - 1]}`,
		number: null,
		ribbon: tierBars(ink, C.cream, tier),
		rim: scallop(16, KIT_R, KIT_R - 1.8),
		snow: false,
		text: under(ROMAN[tier - 1] as string),
		tier,
	};
}

export const KIT_MEDALS: KitMedal[] = [
	...CONTRIBUTOR_COMMITS.map((_, i) => contributor(i + 1)),
	...DONOR_CENTS.map((_, i) => donor(i + 1)),
	...YEAR_STEPS.map((from, i) => years(from, i + 1)),
	...ADVENT_STEPS.map((doors, i) => smissmas(doors, i + 1)),
	...SANTA_STEPS.map((step, i) => secretSanta(step, i + 1)),
	...CHALLENGE_SETS.map((sets, i) => challenges(sets, i + 1)),
	...CONTRACT_RANKS.map((rank, i) => contracts(rank, i + 1)),
	...Object.keys(CARD_SETS).flatMap((series) =>
		CARD_SET_LEVELS.map((level) => cardSet(Number(series), level))
	),
];

const BY_KEY = new Map(KIT_MEDALS.map((m) => [m.key, m]));

/** A family medal by key, or undefined. */
export const kitMedal = (key: string): KitMedal | undefined => BY_KEY.get(key);

/** The years model for a count of years (1-2, 3-4, 5-6, 7-9, 10 and up). */
export function yearsKey(count: number): string {
	let from: number = YEAR_STEPS[0];
	for (const step of YEAR_STEPS) {
		if (count >= step) {
			from = step;
		}
	}
	return `years:${from}`;
}
