/**
 * Fort Fortune (arcade): the name, the reel strip, the maps and every number
 * of the game. Shared by the server (which decides everything) and the web
 * (which only shows what the server answered). Zod free: client bundles
 * import it. The pure rules built on these numbers are in ./fortune-rules,
 * the request and response schemas in ./fortune.
 *
 * Money rule: nothing of value goes in. Spins come only from the timer, the
 * daily check-in and Sandvich wins; coins are the game's own closed currency
 * and never touch the wallet. What leaves is XP (`mapXp`) and credits for a
 * finished map (`mapCreditsCents`), the credits only inside the weekly cap
 * Titan Farm uses. Never gems, never items.
 */
import type { RegenRules } from "./regen-clock";

/** Internal id: routes, files, the feature flag and the collections. Never shown. */
export const FORTUNE_ID = "fortune";
/** The display name. The one place it lives: rename the game here. */
export const FORTUNE_NAME = "Fort Fortune";
/** One sentence about the game, for the page's header and description. */
export const FORTUNE_TAGLINE =
	"Spin the reels, build TF2 maps one landmark at a time, and attack or raid the maps of other players.";

/* --------------------------------- symbols -------------------------------- */

export const FORTUNE_SYMBOLS = [
	"coin",
	"australium",
	"rocket",
	"knife",
	"uber",
	"sandvich",
] as const;
export type FortuneSymbol = (typeof FORTUNE_SYMBOLS)[number];
/** The three faces of one spin, left to right. */
export type FortuneReels = [FortuneSymbol, FortuneSymbol, FortuneSymbol];

/** What each face is called in text (alt texts, the plain interface). */
export const FORTUNE_SYMBOL_NAMES: Readonly<Record<FortuneSymbol, string>> = {
	australium: "Australium",
	coin: "Coin",
	knife: "Knife",
	rocket: "Rocket",
	sandvich: "Sandvich",
	uber: "Uber",
};

/**
 * Stops of each symbol on the reel strip. All three reels use this strip and
 * stop independently, each on one uniformly drawn stop: the faces shown are
 * the faces drawn, and nothing is reshaped after the draw.
 */
export const FORTUNE_REEL_WEIGHTS: Readonly<Record<FortuneSymbol, number>> = {
	australium: 6,
	coin: 21,
	knife: 17,
	rocket: 26,
	sandvich: 10,
	uber: 20,
};

/** Stops on the strip (the weights add up to this). */
export const FORTUNE_REEL_STOPS = FORTUNE_SYMBOLS.reduce(
	(sum, symbol) => sum + FORTUNE_REEL_WEIGHTS[symbol],
	0
);

export const isFortuneSymbol = (value: string): value is FortuneSymbol =>
	(FORTUNE_SYMBOLS as readonly string[]).includes(value);

/** Allowed bets: spins one pull costs, and what its outcome is multiplied by. */
export const FORTUNE_BETS = [1, 2, 3, 5] as const;
export type FortuneBet = (typeof FORTUNE_BETS)[number];

export const isFortuneBet = (value: number): value is FortuneBet =>
	(FORTUNE_BETS as readonly number[]).includes(value);

/* --------------------------------- numbers -------------------------------- */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export const FORTUNE_RULES = {
	/** Coins an attack pays when the target's Uber blocks it (base, see `fortuneCoins`). */
	attackBlockedCoins: 200,
	/** Coins an attack pays when it lands (base). */
	attackHitCoins: 800,
	/** Coins three rockets pay when nobody can be attacked (base). */
	attackNoTargetCoins: 400,
	/** Coins for 0, 1, 2 and 3 Australium bars on the line (base). */
	australiumLineCoins: [0, 150, 600, 10_000],
	/** Bonus spins may stack up to this (check-in, Sandvich wins). */
	bonusCap: 120,
	/** Bonus spins of the daily check-in. */
	checkInSpins: 15,
	/** Coins for 0, 1, 2 and 3 coins on the line (base). */
	coinLineCoins: [0, 25, 70, 500],
	/** Stage and repair costs of each map, in percent of the first map's. */
	costScalePercent: [100, 160, 250, 380, 560, 800, 1150, 1600, 2200, 3000],
	/** Hits kept in a player's log. */
	hitsKept: 30,
	/** A player who has not played for this long cannot be attacked or raided. */
	inactiveMs: 72 * HOUR_MS,
	/** Cost of each landmark of a map, in percent of the stage cost (first to fifth). */
	landmarkCostPercent: [100, 115, 130, 145, 160],
	/** Rows of the leaderboard. */
	leaderboardRows: 50,
	/**
	 * Credits (cents) for finishing each map, paid once per player and map and
	 * only inside the weekly credit cap Titan Farm uses (one cap for both).
	 */
	mapCreditsCents: [500, 600, 700, 800, 1000, 1200, 1400, 1600, 1800, 2000],
	/** XP for finishing each map, paid once per player and map. */
	mapXp: [300, 350, 400, 500, 600, 700, 800, 900, 1050, 1200],
	/** Stages of a landmark. */
	maxStage: 3,
	/** A new player cannot be attacked or raided for this long after the first spin. */
	newPlayerMs: 24 * HOUR_MS,
	/** One attacker may hit the same target once per this long (attack or raid). */
	pairCooldownMs: 8 * HOUR_MS,
	/** Coins every win pays on each map, in percent of the first map's. */
	payScalePercent: [100, 130, 170, 220, 280, 350, 440, 550, 680, 840],
	/** A pending attack or raid not played for this long resolves itself. */
	pendingMs: 30 * MINUTE_MS,
	/** Share of a raid's pot in each of the four crates (shuffled by the server). */
	raidCratePercent: [50, 30, 20, 0],
	/** Coins a raid never takes: the target keeps this much (times their map's cost scale). */
	raidFloorCoins: 400,
	/** Coins three knives pay when nobody can be raided (base). */
	raidNoTargetCoins: 600,
	/** Most coins one attacker takes from one target per UTC day (base). */
	raidPairDailyCoins: 6000,
	/** Crates the raider opens. */
	raidPicks: 3,
	/** Most coins in one raid's pot (base). */
	raidPotCapCoins: 3000,
	/** Percent of the target's stash above the floor a raid may hold, per bet point. */
	raidSharePercentPerBet: 12,
	/** Raid coins one player may take per UTC week, in full bet 1 pots. */
	raidWeeklyPots: 20,
	/** Regen fills only up to this. */
	regenCap: 40,
	/** One spin every this many milliseconds while below `regenCap`. */
	regenMs: 10 * MINUTE_MS,
	/** Repair cost in percent of the cost of the stage the landmark stands at. */
	repairPercent: 40,
	/** Days a hit can be answered with a revenge attack. */
	revengeDays: 7,
	/** Bonus spins three Sandviches give (times the bet). */
	sandvichSpins: 25,
	/** Ubers one player may hold. */
	shieldCap: 3,
	/** Coins an Uber pays when it does not fit (base). */
	shieldFullCoins: 300,
	/** Cost of stage 1, 2 and 3 of the first landmark of the first map. */
	stageCostCoins: [200, 450, 900],
	/** Friends and revenge targets offered for an attack. */
	switchTargets: 12,
	/** After a hit, a player is left alone by the server's pick for this long. */
	targetRestMs: 30 * MINUTE_MS,
} as const satisfies RegenRules & Record<string, number | readonly number[]>;

/** Spins the timer gives per hour. */
export const FORTUNE_SPINS_PER_HOUR = HOUR_MS / FORTUNE_RULES.regenMs;

/* ---------------------------------- maps ---------------------------------- */

export interface FortuneLandmark {
	id: string;
	name: string;
	/** Position on the scene, percent of its width. */
	x: number;
	/** Position on the scene, percent of its height. */
	y: number;
}

export interface FortuneMap {
	/** The map file, for the art credits. */
	bsp: string;
	id: string;
	landmarks: readonly FortuneLandmark[];
	name: string;
}

/** Landmarks of every map: the costs and the scene layouts count on it. */
export const FORTUNE_LANDMARKS_PER_MAP = 5;

/**
 * The five places on every map scene in percent of the scene, x and y at
 * the foot of a landmark: back left, back middle, back right, front left,
 * front right. The scene places each render from its art; these are the
 * fallback for anything drawn without it.
 */
export const FORTUNE_SLOTS = [
	{ x: 18, y: 39 },
	{ x: 50, y: 35 },
	{ x: 82, y: 39 },
	{ x: 31, y: 74 },
	{ x: 70, y: 75 },
] as const;

type LandmarkNames = readonly [
	[string, string],
	[string, string],
	[string, string],
	[string, string],
	[string, string],
];

/** A map entry: its landmarks, as `[id, name]`, fill the slots in order. */
const mapEntry = (
	bsp: string,
	id: string,
	name: string,
	landmarks: LandmarkNames
): FortuneMap => ({
	bsp,
	id,
	landmarks: landmarks.map(([landmarkId, landmarkName], i) => ({
		id: landmarkId,
		name: landmarkName,
		...(FORTUNE_SLOTS[i] ?? FORTUNE_SLOTS[0]),
	})),
	name,
});

/**
 * The levels, in order, with Designer's landmarks in slot order (DESIGN-ANSWERS,
 * 9 Dec 2026). A map is finished when all its landmarks are built and repaired.
 */
export const FORTUNE_MAPS: readonly FortuneMap[] = [
	mapEntry("ctf_2fort", "2fort", "2Fort", [
		["red-fort", "RED Fort"],
		["bridge", "The Bridge"],
		["blu-fort", "BLU Fort"],
		["sewers", "The Sewers"],
		["intel-room", "Intel Room"],
	]),
	mapEntry("cp_well", "well", "Well", [
		["red-rocket-room", "RED Rocket Room"],
		["railway", "Railway Building"],
		["blu-rocket-room", "BLU Rocket Room"],
		["red-yard", "RED Yard"],
		["blu-yard", "BLU Yard"],
	]),
	mapEntry("cp_granary", "granary", "Granary", [
		["red-hq", "RED Headquarters"],
		["middle-point", "Middle Point"],
		["blu-hq", "BLU Headquarters"],
		["red-house", "RED House"],
		["blu-house", "BLU House"],
	]),
	mapEntry("pl_badwater", "badwater", "Badwater Basin", [
		["roof", "The Roof"],
		["silos", "The Silos"],
		["attic", "The Attic"],
		["bunker", "The Bunker"],
		["pit", "The Pit"],
	]),
	mapEntry("cp_gravelpit", "gravelpit", "Gravel Pit", [
		["radar", "Radar"],
		["laser-tower", "Laser Tower"],
		["red-base", "RED Base"],
		["radio-tower", "Radio Tower"],
		["siding", "Rail Siding"],
	]),
	mapEntry("cp_dustbowl", "dustbowl", "Dustbowl", [
		["pillbox", "The Pillbox"],
		["rocket", "The Rocket"],
		["factory", "The Factory"],
		["balcony-house", "Balcony House"],
		["middle-building", "Middle Building"],
	]),
	mapEntry("pl_upward", "upward", "Upward", [
		["house", "The House"],
		["spiral-bridge", "Spiraling Bridge"],
		["tiles-building", "Tiles Building"],
		["b-hut", "B Hut"],
		["pit", "The Pit"],
	]),
	mapEntry("pl_thundermountain", "thundermountain", "Thunder Mountain", [
		["log-house", "Log House"],
		["spiral", "The Spiral"],
		["sawmill", "The Sawmill"],
		["barn", "The Barn"],
		["binksi-logging", "Binksi Logging"],
	]),
	mapEntry("koth_harvest_final", "harvest", "Harvest", [
		["red-farmhouse", "RED Farmhouse"],
		["center-shed", "Center Shed"],
		["blu-farmhouse", "BLU Farmhouse"],
		["red-side-shed", "RED Side Shed"],
		["blu-side-shed", "BLU Side Shed"],
	]),
	mapEntry("koth_viaduct", "viaduct", "Viaduct", [
		["red-scullery", "RED Scullery"],
		["viaduct", "The Viaduct"],
		["blu-scullery", "BLU Scullery"],
		["shack", "The Shack"],
		["transition-building", "Transition Building"],
	]),
];

/**
 * Maps players can reach: the first ones whose art has shipped. Raise it when
 * the next map's art lands; a player waiting on the last finished map moves on
 * at their next load (fortuneCatchUp).
 */
export const FORTUNE_PLAYABLE_MAPS = 5;

/** Index of the last playable map: a player who finished it stays on it. */
export const FORTUNE_LAST_MAP =
	Math.min(FORTUNE_PLAYABLE_MAPS, FORTUNE_MAPS.length) - 1;

/** The map at an index, clamped into the list (a finished game stays on the last map). */
export function fortuneMap(index: number): FortuneMap {
	const map =
		FORTUNE_MAPS[Math.min(Math.max(0, Math.trunc(index)), FORTUNE_LAST_MAP)];
	if (!map) {
		throw new Error("The map list is empty");
	}
	return map;
}

/** Position of a landmark on its map (-1 when the map has no such landmark). */
export const fortuneLandmarkIndex = (
	map: FortuneMap,
	landmarkId: string
): number => map.landmarks.findIndex((l) => l.id === landmarkId);

/** A map by its id (other players' maps arrive as ids). */
export const fortuneMapById = (id: string): FortuneMap | undefined =>
	FORTUNE_MAPS.find((map) => map.id === id);
