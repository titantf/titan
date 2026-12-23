// Medals as inventory items (titantf/titan#769). Every medal of the medal
// collection (/inventory/medals) is also a store item of type "Medal", one
// per medal id, that the server hands a player once they earn it
// (apps/server services/medals/items.ts). A medal item never changes hands:
// it is not tradable, marketable or giftable, and the item gateway refuses
// to trade, list, stake or wrap one (services/medals/locked.ts).
//
// The ids, names and rules are the web collection's (apps/web
// components/inventory/medals/medal-catalog.ts); medal-items.test.ts there
// checks that both give the same medals, names and earned ids. The store
// item's `function` is "medal:<medal id>", so any client can find its art.
//
// Pure data and functions: web, native and the server import this file.
import { COLLECTOR_RANKS } from "./collector-levels";
import { CLASS_TIERS } from "./contract-time";
import {
	LEGACY_BADGE_TITAN1,
	LEGACY_BADGE_TITAN2,
	LEGACY_BADGE_TITAN3,
} from "./flair-legacy";
import type { ItemQuality } from "./items";
import type { MedalProgress } from "./medal-progress";
import { medalRarity } from "./medal-rarity";
import type { PlayerLevelsResponse } from "./player-levels";
import type { SeasonBadgeKind } from "./progression";
import { REBIRTH_BADGES } from "./rebirth";

/** The stored item type of a medal. */
export const MEDAL_ITEM_TYPE = "Medal";

/** Whether an item type is the medal type. */
export const isMedalItemType = (type: string | null | undefined): boolean =>
	(type ?? "").trim() === MEDAL_ITEM_TYPE;

const MEDAL_FUNCTION_PREFIX = "medal:";

/** The store item `function` of a medal: "medal:<medal id>". */
export const medalItemFunction = (id: string): string =>
	`${MEDAL_FUNCTION_PREFIX}${id}`;

/**
 * The picture of a medal's store item: its drawing in the collection, as a
 * file (apps/web/public/art/medals, made by apps/web/scripts/medal-art).
 */
export const medalItemImage = (id: string): string => `art/medals/${id}.webp`;

/** The medal id of a medal item's `function`, or null for any other item. */
export function medalIdOfFunction(
	fn: string | null | undefined
): string | null {
	const value = (fn ?? "").trim();
	return value.startsWith(MEDAL_FUNCTION_PREFIX)
		? value.slice(MEDAL_FUNCTION_PREFIX.length) || null
		: null;
}

/** What the rules read of a player's seasons (PlayerSeasonsResponse). */
export interface MedalSeasonFacts {
	badges: readonly { kind: SeasonBadgeKind }[];
	current: { standing: { level: number } | null } | null;
	history: readonly { level: number }[];
	ranks: readonly { rank: number }[];
}

/** What the earned rules read: the reads the collection page makes. */
export interface MedalEarnSources {
	/** Owned legacy flair ids (the Titan 1, 2 and 3 medals). */
	flair: { owned: readonly string[] } | null;
	levels: PlayerLevelsResponse | null;
	progress: MedalProgress | null;
	seasons: MedalSeasonFacts | null;
	/** Whole years with Titan (null: not known). */
	years: number | null;
}

/** The numbers the rules compare, worked out once per player. */
export interface MedalFacts {
	adventDoors: number;
	cards: { complete: boolean; level: number };
	careerBest: number;
	challengeSets: number;
	commits: number;
	contractRanks: ReadonlySet<string>;
	donatedCents: number;
	items: { complete: boolean; level: number };
	legacy: ReadonlySet<string>;
	pass: boolean;
	rankMetals: ReadonlySet<string>;
	rebirths: number;
	santa: MedalProgress["santa"];
	seasonBest: number;
	seasonEnd: ReadonlySet<SeasonBadgeKind>;
	years: number;
}

export interface MedalItemDef {
	earned: (facts: MedalFacts) => boolean;
	/** The collection's family ("career", "donor"...). */
	family: string;
	/** The collection's medal id (`?medal=` on /inventory/medals). */
	id: string;
	name: string;
	/** Its rarity (medal-rarity.ts), never Common. */
	quality: ItemQuality;
}

const GRADES = [
	"Civilian",
	"Freelance",
	"Mercenary",
	"Commando",
	"Assassin",
	"Elite",
] as const;
const METALS = ["Bronze", "Silver", "Gold", "Platinum", "Diamond"] as const;
const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"] as const;
const PRESTIGE_FROM = 1201;
const RIMS = [
	["plain", 1, "Season card"],
	["bronze", 5, "Bronze rim"],
	["silver", 15, "Silver rim"],
	["gold", 30, "Gold rim"],
	["spectrum", 50, "Spectrum rim"],
] as const;
const SEASON_END: readonly [SeasonBadgeKind, string][] = [
	["top1", "Season champion"],
	["top10", "Top 10"],
	["top100", "Top 100"],
	["level5", "Season level 5"],
	["level15", "Season level 15"],
	["level30", "Season level 30"],
	["level50", "Season level 50"],
];
/** Season rank metals, best first: the last place each covers and its name. */
const RANK_METALS = [
	["australium", 1, "Champion"],
	["gold", 3, "Top 3"],
	["silver", 10, "Top 10"],
	["bronze", 25, "Top 25"],
	["steel", 50, "Top 50"],
	["tin", Number.POSITIVE_INFINITY, "Top 100"],
] as const;

/** The metal of a final season place (web season-rank-badge rankLook). */
export const rankMetal = (place: number): string =>
	RANK_METALS.find(([, to]) => place <= to)?.[0] ?? "tin";

// The kit families (packages/site components/badges-3d/medal-kit.ts).
const ROMAN = ["I", "II", "III", "IV", "V", "VI"] as const;
const CONTRIBUTOR_COMMITS = [1, 10, 50, 150, 500] as const;
const DONOR_CENTS = [500, 2500, 5000, 10_000, 25_000, 50_000] as const;
const YEAR_STEPS = [1, 3, 5, 7, 10] as const;
const ADVENT: readonly [number, string][] = [
	[1, "First Door"],
	[12, "Twelve Doors"],
	[25, "Every Door"],
];
const SANTA: readonly [keyof MedalProgress["santa"], string][] = [
	["joined", "Secret Santa"],
	["gave", "Gift Giver"],
	["opened", "Gift Opened"],
];
const CHALLENGE_SETS = [1, 5, 10, 25, 50] as const;
const CONTRACT_NAMES: Record<(typeof CLASS_TIERS)[number], string> = {
	grand: "Grand Contract",
	s: "S Class",
	ss: "SS Class",
	sss: "SSS Class",
	year10: "10 Year Contract",
	year100: "100 Year Contract",
};

const def = (
	family: string,
	id: string,
	name: string,
	earned: MedalItemDef["earned"]
): MedalItemDef => ({ earned, family, id, name, quality: medalRarity(id) });

function careerDefs(): MedalItemDef[] {
	const out: MedalItemDef[] = [];
	for (let tier = 1; tier <= NUMERALS.length; tier += 1) {
		GRADES.forEach((grade, g) => {
			const from = tier === 1 ? 1 + g * 25 : 151 + (tier - 2) * 150 + g * 25;
			out.push(
				def(
					"career",
					`career-${g}-${tier}`,
					`${grade} ${NUMERALS[tier - 1]}`,
					(f) => f.careerBest >= from
				)
			);
		});
	}
	METALS.forEach((metal, m) => {
		for (let stars = 1; stars <= 5; stars += 1) {
			const from = PRESTIGE_FROM + (m * 5 + stars - 1) * 100;
			out.push(
				def(
					"prestige",
					`prestige-${m}-${stars}`,
					`${metal} ${"★".repeat(stars)}`,
					(f) => f.careerBest >= from
				)
			);
		}
	});
	return out;
}

function seasonDefs(): MedalItemDef[] {
	const out = RIMS.map(([rim, from, name]) =>
		def("season", `season-${rim}-0`, name, (f) => f.seasonBest >= from)
	);
	for (let stars = 1; stars <= 5; stars += 1) {
		const from = 50 + stars * 50;
		out.push(
			def(
				"season",
				`season-spectrum-${stars}`,
				`Spectrum ${"★".repeat(stars)}`,
				(f) => f.seasonBest >= from
			)
		);
	}
	out.push(def("pass", "pass-number", "Battle pass", (f) => f.pass));
	return out;
}

function collectorDefs(of: "items" | "cards"): MedalItemDef[] {
	const what = of === "items" ? "Item collector" : "Card collector";
	const out = COLLECTOR_RANKS.map((rank, r) => {
		const from = r === 0 ? 1 : r * 5;
		return def(
			"collector",
			`collector-${of}-${r}`,
			`${what}, ${rank}`,
			(f) => f[of].level >= from
		);
	});
	out.push(
		def(
			"collector",
			`collector-${of}-complete`,
			`${what}, Completionist`,
			(f) => f[of].complete
		)
	);
	return out;
}

function seasonResultDefs(): MedalItemDef[] {
	const out = REBIRTH_BADGES.map((n) =>
		def(
			"rebirth",
			`rebirth-${n}`,
			n === 1 ? "1 rebirth" : `${n} rebirths`,
			(f) => f.rebirths >= n
		)
	);
	for (const [kind, name] of SEASON_END) {
		out.push(
			def("season-end", `season-end-${kind}`, name, (f) =>
				f.seasonEnd.has(kind)
			)
		);
	}
	for (const [metal, , name] of RANK_METALS) {
		out.push(
			def("season-rank", `season-rank-${metal}`, name, (f) =>
				f.rankMetals.has(metal)
			)
		);
	}
	out.push(
		def("legacy", "legacy-1", "Titan 1 medal", (f) =>
			f.legacy.has(LEGACY_BADGE_TITAN1)
		),
		def("legacy", "legacy-2", "Titan 2 Legacy", (f) =>
			f.legacy.has(LEGACY_BADGE_TITAN2)
		),
		def("legacy", "legacy-3", "Titan 3 medal", (f) =>
			f.legacy.has(LEGACY_BADGE_TITAN3)
		)
	);
	return out;
}

function familyDefs(): MedalItemDef[] {
	return [
		...YEAR_STEPS.map((n) =>
			def(
				"years",
				`years-${n}`,
				n === 1 ? "1 Year with Titan" : `${n} Years with Titan`,
				(f) => f.years >= n
			)
		),
		...CONTRIBUTOR_COMMITS.map((need, i) =>
			def(
				"contributor",
				`contributor-${i + 1}`,
				`Contributor ${ROMAN[i]}`,
				(f) => f.commits >= need
			)
		),
		...DONOR_CENTS.map((need, i) =>
			def(
				"donor",
				`donor-${i + 1}`,
				`Donor ${ROMAN[i]}`,
				(f) => f.donatedCents >= need
			)
		),
		...CHALLENGE_SETS.map((n) =>
			def(
				"challenges",
				`challenges-${n}`,
				n === 1 ? "First Set" : `${n} Sets`,
				(f) => f.challengeSets >= n
			)
		),
		...CLASS_TIERS.map((rank) =>
			def("contracts", `contracts-${rank}`, CONTRACT_NAMES[rank], (f) =>
				f.contractRanks.has(rank)
			)
		),
		...ADVENT.map(([doors, name]) =>
			def("smissmas", `smissmas-${doors}`, name, (f) => f.adventDoors >= doors)
		),
		...SANTA.map(([step, name]) =>
			def(
				"secret-santa",
				`secret-santa-${step}`,
				name,
				(f) => f.santa[step] !== null
			)
		),
	];
}

/** Every medal, in the collection's order. */
export const MEDAL_ITEMS: readonly MedalItemDef[] = [
	...careerDefs(),
	...seasonDefs(),
	...collectorDefs("items"),
	...collectorDefs("cards"),
	...seasonResultDefs(),
	...familyDefs(),
];

const BY_ID = new Map(MEDAL_ITEMS.map((m) => [m.id, m]));

/** The medal of an id, or undefined. */
export const medalItemDef = (id: string): MedalItemDef | undefined =>
	BY_ID.get(id);

/** The store item of a medal as players read it. */
export function medalItemDescription(medal: MedalItemDef): string {
	return `A medal from your medal collection (${medal.family.replace("-", " ")}). It stays with the player who earned it: it cannot be traded, listed on the market or given.`;
}

/** The best season level ever reached (history, the running season, levels). */
function seasonBestOf(s: MedalEarnSources): number {
	const levels = [
		...(s.seasons?.history ?? []).map((h) => h.level),
		s.seasons?.current?.standing?.level,
		s.levels?.season,
	];
	return Math.max(0, ...levels.map((l) => l ?? 0));
}

/** The numbers behind every rule, from the collection's reads. */
export function medalFacts(s: MedalEarnSources): MedalFacts {
	const { levels, progress: p } = s;
	return {
		adventDoors: Math.max(0, ...(p?.advent ?? []).map((y) => y.doors)),
		cards: {
			complete: Boolean(levels?.cards?.complete),
			level: levels?.cards?.level ?? 0,
		},
		careerBest: Math.max(levels?.careerLifetime ?? 0, levels?.career ?? 0),
		challengeSets: p?.challengeSets ?? 0,
		commits: p?.commits ?? 0,
		contractRanks: new Set(p?.contractRanks ?? []),
		donatedCents: p?.donatedCents ?? 0,
		items: {
			complete: Boolean(levels?.items?.complete),
			level: levels?.items?.level ?? 0,
		},
		legacy: new Set(s.flair?.owned ?? []),
		pass: (levels?.battlepass ?? null) !== null,
		rankMetals: new Set((s.seasons?.ranks ?? []).map((r) => rankMetal(r.rank))),
		rebirths: levels?.rebirths ?? 0,
		santa: p?.santa ?? { gave: null, joined: null, opened: null },
		seasonBest: seasonBestOf(s),
		seasonEnd: new Set((s.seasons?.badges ?? []).map((b) => b.kind)),
		years: s.years ?? 0,
	};
}

/** The ids of every medal the sources earn, in the collection's order. */
export function earnedMedalIds(s: MedalEarnSources): string[] {
	const facts = medalFacts(s);
	return MEDAL_ITEMS.filter((m) => m.earned(facts)).map((m) => m.id);
}

const NO_FACTS = medalFacts({
	flair: null,
	levels: null,
	progress: null,
	seasons: null,
	years: null,
});

/** Whether going from `before` to `after` in one number earns a medal. */
const earnsMedal = (
	key: "careerBest" | "seasonBest",
	before: number,
	after: number
): boolean =>
	after > before &&
	MEDAL_ITEMS.some(
		(m) =>
			!m.earned({ ...NO_FACTS, [key]: before }) &&
			m.earned({ ...NO_FACTS, [key]: after })
	);

/** Whether a career level-up (lifetime levels) reaches a new medal. */
export const careerMedalReached = (before: number, after: number): boolean =>
	earnsMedal("careerBest", before, after);

/** Whether a season level-up reaches a new medal (0: no level yet). */
export const seasonMedalReached = (before: number, after: number): boolean =>
	earnsMedal("seasonBest", before, after);
