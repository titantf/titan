// What Mines, Plinko and Slide share (#6313): games of one player against the
// table, played with Lucky Coins. Read by the server and the pages. Imports
// ./crash-rules only (zod-free.test.ts): the tables, the limits of a bet and
// the top of 100x (Mines and Slide) are the ones of crash.
//
// A multiplier is a whole number of hundredths everywhere: 231 is 2.31x.
import {
	CRASH_TABLE_NAMES,
	CRASH_TABLES,
	CRASH_TOP,
	type CrashTable,
	crashLimits,
	crashPayout,
	crashText,
	isCrashTable,
} from "./crash-rules";

export const SOLO_GAMES = ["mines", "plinko", "slide"] as const;
export type SoloGame = (typeof SOLO_GAMES)[number];

export const SOLO_GAME_NAMES: Record<SoloGame, string> = {
	mines: "Mines",
	plinko: "Plinko",
	slide: "Slide",
};

/** The tables, by stake. */
export const SOLO_TABLES = CRASH_TABLES;
export type SoloTable = CrashTable;
export const SOLO_TABLE_NAMES = CRASH_TABLE_NAMES;
export const isSoloTable = isCrashTable;

/**
 * 100.00x: the most a target of Slide or the gems of Mines can reach. The outer
 * slots of Plinko pay what ./plinko-rules.ts says, up to 169x.
 */
export const SOLO_TOP = CRASH_TOP;

/** Whole coins for a round that won, the bet included; rounded down. */
export const soloPayout = crashPayout;
/** 231 as "2.31x". */
export const soloText = crashText;

/**
 * A Plinko bet is a multiple of this. Its pays have one decimal, so every
 * payout is a whole number of coins and none is lost to rounding.
 */
export const PLINKO_STEP = 10;

/** What a bet goes up by. */
export const soloStep = (game: SoloGame): number =>
	game === "plinko" ? PLINKO_STEP : 1;

/** The least and the most Lucky Coins of one bet. */
export function soloLimits(
	game: SoloGame,
	table: SoloTable
): { max: number; min: number } {
	const { max, min } = crashLimits(table);
	return { max, min: Math.max(min, soloStep(game)) };
}

/** Why this bet is not allowed at the table, or null. */
export function soloLimitError(
	game: SoloGame,
	table: SoloTable,
	coins: number
): string | null {
	const { max, min } = soloLimits(game, table);
	if (coins < min) {
		return `The smallest bet at this table is ${min.toLocaleString("en-US")}.`;
	}
	if (coins > max) {
		return `The most you can bet here is ${max.toLocaleString("en-US")}.`;
	}
	const step = soloStep(game);
	if (coins % step !== 0) {
		return `Bet a multiple of ${step} Lucky Coins.`;
	}
	return null;
}
