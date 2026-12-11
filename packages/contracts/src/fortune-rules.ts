/**
 * Fort Fortune: the pure rules on top of ./fortune-catalog (reels and lines,
 * the spin tank, stage costs, the raid pot and its crates, and the stated
 * bounds of the pay table). The server calls them with its own clock and its
 * own random numbers; the web only uses them to label what the server
 * answered. Zod free: client bundles import it.
 */
import type { FortuneReels, FortuneSymbol } from "./fortune-catalog";
import {
	FORTUNE_LANDMARKS_PER_MAP,
	FORTUNE_MAPS,
	FORTUNE_REEL_STOPS,
	FORTUNE_REEL_WEIGHTS,
	FORTUNE_RULES,
	FORTUNE_SYMBOLS,
} from "./fortune-catalog";
import type { RegenClock } from "./regen-clock";
import {
	addRegenBonus,
	nextRegenInSeconds,
	regenAt,
	regenFullInSeconds,
	spendRegen,
} from "./regen-clock";

const sum = (values: readonly number[]): number =>
	values.reduce((total, value) => total + value, 0);

/* ---------------------------------- reels --------------------------------- */

/** The symbol at a stop of the reel strip (an integer, 0 ≤ stop < `FORTUNE_REEL_STOPS`). */
export function fortuneSymbolAt(stop: number): FortuneSymbol {
	if (!Number.isInteger(stop) || stop < 0 || stop >= FORTUNE_REEL_STOPS) {
		throw new RangeError(`No reel stop ${stop}`);
	}
	let left = stop;
	for (const symbol of FORTUNE_SYMBOLS) {
		left -= FORTUNE_REEL_WEIGHTS[symbol];
		if (left < 0) {
			return symbol;
		}
	}
	throw new RangeError(`No reel stop ${stop}`);
}

/** Draws one stop: an integer in [0, stops). The server passes its fair RNG. */
export type FortuneDraw = (stops: number) => number;

/** Three independent stops of the same strip. Nothing reads the faces before they are final. */
export const fortuneRollReels = (draw: FortuneDraw): FortuneReels => [
	fortuneSymbolAt(draw(FORTUNE_REEL_STOPS)),
	fortuneSymbolAt(draw(FORTUNE_REEL_STOPS)),
	fortuneSymbolAt(draw(FORTUNE_REEL_STOPS)),
];

export type FortuneAction = "attack" | "raid" | "shield" | "spins";

/** What a line is worth before the map and the bet: an action, base coins, or nothing. */
export type FortuneLine =
	| { kind: "none" }
	| { baseCoins: number; kind: "coins" }
	| { kind: FortuneAction };

const TRIPLE_ACTIONS: Readonly<Partial<Record<FortuneSymbol, FortuneAction>>> =
	{
		knife: "raid",
		rocket: "attack",
		sandvich: "spins",
		uber: "shield",
	};

/**
 * Reads a line. Three rockets, knives, Ubers or Sandviches are an action.
 * Otherwise every coin and Australium bar on the line pays by how many there
 * are (three included); any other mix pays nothing.
 */
export function fortuneLine(reels: readonly FortuneSymbol[]): FortuneLine {
	const [first] = reels;
	if (first && reels.every((symbol) => symbol === first)) {
		const action = TRIPLE_ACTIONS[first];
		if (action) {
			return { kind: action };
		}
	}
	const count = (wanted: FortuneSymbol) =>
		reels.filter((symbol) => symbol === wanted).length;
	const baseCoins =
		(FORTUNE_RULES.coinLineCoins[count("coin")] ?? 0) +
		(FORTUNE_RULES.australiumLineCoins[count("australium")] ?? 0);
	return baseCoins > 0 ? { baseCoins, kind: "coins" } : { kind: "none" };
}

const ALL_REELS = [0, 1, 2] as const;

/**
 * The reels whose faces paid: every reel of a triple, the coin and Australium
 * faces that a coin line counted, nothing when the line paid nothing.
 */
export function fortunePaylines(
	reels: readonly FortuneSymbol[],
	line: FortuneLine
): number[] {
	if (line.kind === "none") {
		return [];
	}
	if (line.kind !== "coins") {
		return [...ALL_REELS];
	}
	const tableOf = (symbol: FortuneSymbol) => {
		if (symbol === "coin") {
			return FORTUNE_RULES.coinLineCoins;
		}
		return symbol === "australium" ? FORTUNE_RULES.australiumLineCoins : null;
	};
	const paid = (symbol: FortuneSymbol): boolean => {
		const count = reels.filter((face) => face === symbol).length;
		return (tableOf(symbol)?.[count] ?? 0) > 0;
	};
	return ALL_REELS.filter((reel) => {
		const symbol = reels[reel];
		return symbol !== undefined && paid(symbol);
	});
}

/* --------------------------------- scaling -------------------------------- */

/** A per-map percent, clamped into the table (maps past its end keep the last value). */
function scaleAt(table: readonly number[], mapIndex: number): number {
	const index = Math.min(Math.max(0, Math.trunc(mapIndex)), table.length - 1);
	return table[index] ?? 100;
}

export const fortunePayScale = (mapIndex: number): number =>
	scaleAt(FORTUNE_RULES.payScalePercent, mapIndex);

export const fortuneCostScale = (mapIndex: number): number =>
	scaleAt(FORTUNE_RULES.costScalePercent, mapIndex);

/** Coins a base amount pays to a player on `mapIndex` at `bet`. */
export const fortuneCoins = (
	base: number,
	mapIndex: number,
	bet: number
): number => Math.floor((base * fortunePayScale(mapIndex)) / 100) * bet;

/** XP for finishing the map at `mapIndex` (0 past the end of the table). */
export const fortuneMapXp = (mapIndex: number): number =>
	FORTUNE_RULES.mapXp[mapIndex] ?? 0;

/** Credits (cents, before the weekly cap) for finishing the map at `mapIndex`. */
export const fortuneMapCredits = (mapIndex: number): number =>
	FORTUNE_RULES.mapCreditsCents[mapIndex] ?? 0;

/* ---------------------------------- spins --------------------------------- */

export const spinsAt = (clock: RegenClock, now: number): RegenClock =>
	regenAt(clock, now, FORTUNE_RULES);

/** Add bonus spins (check-in, Sandvich wins): may pass the regen cap, never `bonusCap`. */
export const addBonusSpins = (
	clock: RegenClock,
	amount: number,
	now: number
): RegenClock => addRegenBonus(clock, amount, now, FORTUNE_RULES);

/** Spend spins (the caller checked there are enough). */
export const spendSpins = (
	clock: RegenClock,
	amount: number,
	now: number
): RegenClock => spendRegen(clock, amount, now, FORTUNE_RULES);

export const nextSpinInSeconds = (
	clock: RegenClock,
	now: number
): number | null => nextRegenInSeconds(clock, now, FORTUNE_RULES);

export const spinsFullInSeconds = (clock: RegenClock, now: number): number =>
	regenFullInSeconds(clock, now, FORTUNE_RULES);

/* ---------------------------------- costs --------------------------------- */

const round10 = (coins: number): number => Math.round(coins / 10) * 10;

/** Coins to build `stage` (1 to `maxStage`) of a landmark, by its position on the map. */
export function fortuneStageCost(
	mapIndex: number,
	landmarkIndex: number,
	stage: number
): number {
	const base = FORTUNE_RULES.stageCostCoins[stage - 1];
	const share = FORTUNE_RULES.landmarkCostPercent[landmarkIndex];
	if (base === undefined || share === undefined) {
		throw new RangeError(`No stage ${stage} of landmark ${landmarkIndex}`);
	}
	return round10((base * share * fortuneCostScale(mapIndex)) / 10_000);
}

/** Coins for the stage after `stage`; null when the landmark is finished. */
export const fortuneNextCost = (
	mapIndex: number,
	landmarkIndex: number,
	stage: number
): number | null =>
	stage >= FORTUNE_RULES.maxStage
		? null
		: fortuneStageCost(mapIndex, landmarkIndex, stage + 1);

/** Coins to repair a damaged landmark standing at `stage` (1 or higher). */
export const fortuneRepairCost = (
	mapIndex: number,
	landmarkIndex: number,
	stage: number
): number =>
	round10(
		(fortuneStageCost(mapIndex, landmarkIndex, stage) *
			FORTUNE_RULES.repairPercent) /
			100
	);

/** Coins to build a whole map, without repairs. */
export function fortuneMapCost(mapIndex: number): number {
	let total = 0;
	for (let l = 0; l < FORTUNE_LANDMARKS_PER_MAP; l += 1) {
		for (let stage = 1; stage <= FORTUNE_RULES.maxStage; stage += 1) {
			total += fortuneStageCost(mapIndex, l, stage);
		}
	}
	return total;
}

/* ---------------------------------- raids --------------------------------- */

/** Coins a raid never takes from a player on `mapIndex`. */
export const fortuneRaidFloor = (mapIndex: number): number =>
	Math.floor((FORTUNE_RULES.raidFloorCoins * fortuneCostScale(mapIndex)) / 100);

/** Coins of a stash that raids can reach: what lies above the floor. */
export const fortuneRaidable = (stash: number, mapIndex: number): number =>
	Math.max(0, Math.trunc(stash) - fortuneRaidFloor(mapIndex));

/** Raid coins one player on `mapIndex` may take per UTC week. */
export const fortuneRaidWeeklyCap = (mapIndex: number): number =>
	FORTUNE_RULES.raidWeeklyPots *
	fortuneCoins(FORTUNE_RULES.raidPotCapCoins, mapIndex, 1);

/** Raid coins one attacker on `mapIndex` may take from one target per UTC day. */
export const fortuneRaidPairDailyCap = (mapIndex: number): number =>
	fortuneCoins(FORTUNE_RULES.raidPairDailyCoins, mapIndex, 1);

export interface FortuneRaidLimits {
	attackerMapIndex: number;
	bet: number;
	/** What is left of the attacker's daily cap on this target. */
	pairLeft: number;
	/** Coins the target holds. */
	stash: number;
	targetMapIndex: number;
	/** What is left of the attacker's weekly cap. */
	weekLeft: number;
}

/**
 * Coins in a raid's pot: a share of what the target holds above the floor
 * (bigger with the bet), never more than the pot cap, the attacker's daily
 * cap on this target or the attacker's weekly cap.
 */
export function fortuneRaidPot(limits: FortuneRaidLimits): number {
	const { attackerMapIndex, bet, pairLeft, stash, targetMapIndex, weekLeft } =
		limits;
	const percent = Math.min(100, FORTUNE_RULES.raidSharePercentPerBet * bet);
	const share = Math.floor(
		(fortuneRaidable(stash, targetMapIndex) * percent) / 100
	);
	const cap = fortuneCoins(
		FORTUNE_RULES.raidPotCapCoins,
		attackerMapIndex,
		bet
	);
	return Math.max(0, Math.min(share, cap, pairLeft, weekLeft));
}

/**
 * The four crates of a pot, biggest first (the server shuffles them). They
 * add up to the pot exactly: the biggest crate takes the rounding rest.
 */
export function fortuneRaidCrates(pot: number): number[] {
	const crates = FORTUNE_RULES.raidCratePercent.map((percent) =>
		Math.floor((pot * percent) / 100)
	);
	crates[0] = (crates[0] ?? 0) + pot - sum(crates);
	return crates;
}

/** Most raid coins any player can take in one UTC week, on any map. */
export const fortuneWeeklyRaidBound = (): number =>
	Math.max(...FORTUNE_MAPS.map((_, index) => fortuneRaidWeeklyCap(index)));

/* ------------------------------ stated bounds ----------------------------- */

/** All the XP the game can ever pay one player: every map, once. */
export const fortuneTotalXp = (): number =>
	sum(FORTUNE_MAPS.map((_, index) => fortuneMapXp(index)));

/** All the credits the game can ever pay one player (every map, once), before the weekly cap. */
export const fortuneTotalCredits = (): number =>
	sum(FORTUNE_MAPS.map((_, index) => fortuneMapCredits(index)));

/**
 * Most spins the timer and the check-ins give one player in a UTC week (a
 * full bonus tank carried in included). Sandvich wins come on top, at
 * `fortuneOdds().spinsBack` per spin spent.
 */
export function fortuneMaxTimerSpinsPerWeek(): number {
	const weekMs = 7 * 86_400_000;
	return (
		Math.floor(weekMs / FORTUNE_RULES.regenMs) +
		FORTUNE_RULES.bonusCap +
		7 * FORTUNE_RULES.checkInSpins
	);
}

export interface FortuneOdds {
	/** Chance per spin of three rockets. */
	attack: number;
	/** Base coins the lines pay per spin on average (attacks, raids and full Ubers left out). */
	lineCoins: number;
	/** Chance per spin that the line pays nothing and starts nothing. */
	none: number;
	/** Chance per spin of three knives. */
	raid: number;
	/** Chance per spin of three Ubers. */
	shield: number;
	/** Chance per spin of three Sandviches. */
	spins: number;
	/** Bonus spins won back per spin spent, on average. */
	spinsBack: number;
}

/** The exact odds of the reel strip: every one of the 216 lines, weighed by its stops. */
export function fortuneOdds(): FortuneOdds {
	const odds: FortuneOdds = {
		attack: 0,
		lineCoins: 0,
		none: 0,
		raid: 0,
		shield: 0,
		spins: 0,
		spinsBack: 0,
	};
	const chance = (symbol: FortuneSymbol) =>
		FORTUNE_REEL_WEIGHTS[symbol] / FORTUNE_REEL_STOPS;
	for (const a of FORTUNE_SYMBOLS) {
		for (const b of FORTUNE_SYMBOLS) {
			for (const c of FORTUNE_SYMBOLS) {
				const p = chance(a) * chance(b) * chance(c);
				const line = fortuneLine([a, b, c]);
				if (line.kind === "coins") {
					odds.lineCoins += p * line.baseCoins;
				} else {
					odds[line.kind] += p;
				}
			}
		}
	}
	odds.spinsBack = odds.spins * FORTUNE_RULES.sandvichSpins;
	return odds;
}

/**
 * What the pay table must stay inside, however the numbers are tuned: each
 * pair is a lowest and a highest value. `spinsBack` far below 1 means spins
 * can never feed themselves. The tests hold `fortuneOdds()` and a seeded
 * simulation to these.
 */
export const FORTUNE_BOUNDS = {
	attack: [0.01, 0.03],
	lineCoins: [40, 70],
	raid: [0.003, 0.01],
	shield: [0.004, 0.015],
	spins: [0.0005, 0.003],
	spinsBack: [0.005, 0.05],
} as const satisfies Partial<
	Record<keyof FortuneOdds, readonly [number, number]>
>;

/**
 * True when the catalog tables cover every map of the catalog, the ones still
 * waiting on art included (checked by the tests).
 */
export const fortuneTablesCoverMaps = (): boolean =>
	FORTUNE_RULES.costScalePercent.length >= FORTUNE_MAPS.length &&
	FORTUNE_RULES.payScalePercent.length >= FORTUNE_MAPS.length &&
	FORTUNE_RULES.mapXp.length >= FORTUNE_MAPS.length &&
	FORTUNE_RULES.mapCreditsCents.length >= FORTUNE_MAPS.length &&
	FORTUNE_RULES.landmarkCostPercent.length === FORTUNE_LANDMARKS_PER_MAP &&
	FORTUNE_RULES.stageCostCoins.length === FORTUNE_RULES.maxStage;
