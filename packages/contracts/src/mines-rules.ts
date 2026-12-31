// The rules of Mines (#6313): 25 tiles, some of them mines. Every gem raises
// the multiplier, a mine ends the round, and the player cashes out in between.
// Read by the server and the page. Imports only the rules it stands on
// (zod-free.test.ts).
import { ROULETTE_POCKETS } from "./roulette-rules";
import { SOLO_TOP } from "./solo-rules";

/** Tiles on the board, five by five, counted from 0 in reading order. */
export const MINES_TILES = 25;
export const MINES_SIDE = 5;
export const MINES_MIN = 1;
export const MINES_MAX = 24;
export const MINES_DEFAULT = 3;

/** The chance that the next tile is a gem, with `gems` found already. */
export const minesNextChance = (mines: number, gems: number): number =>
	Math.max(0, MINES_TILES - mines - gems) / Math.max(1, MINES_TILES - gems);

/**
 * What a cash-out pays after `gems` gems: 36/37 of one over the chance to get
 * there, so the table keeps 1/37 at every step, as in roulette. 1.00x before
 * the first gem. Not limited to SOLO_TOP: see minesDone.
 */
export function minesMultiplier(mines: number, gems: number): number {
	if (gems <= 0) {
		return 100;
	}
	let odds = (ROULETTE_POCKETS - 1) / ROULETTE_POCKETS;
	for (let found = 0; found < gems; found += 1) {
		odds /= minesNextChance(mines, found);
	}
	// The tiny addition keeps a rounding error from hiding a full hundredth.
	return Math.floor(100 * odds + 1e-9);
}

/**
 * The round pays by itself: every gem is found, or the next one would go over
 * 100x. It stops before that gem instead of paying less than the gem is worth.
 */
export const minesDone = (mines: number, gems: number): boolean =>
	gems >= MINES_TILES - mines || minesMultiplier(mines, gems + 1) > SOLO_TOP;

/** The most gems a round with so many mines can reach. */
export function minesMostGems(mines: number): number {
	let gems = 1;
	while (!minesDone(mines, gems)) {
		gems += 1;
	}
	return gems;
}

/**
 * All 25 tiles in the order the seeds give them; the first ones are the mines,
 * as many as the player asks for. So the board is fixed before the bet, for
 * every number of mines. `draw(i)` is a number in [0, 1).
 */
export function minesOrder(draw: (step: number) => number): number[] {
	const tiles = Array.from({ length: MINES_TILES }, (_, i) => i);
	for (let i = tiles.length - 1; i > 0; i -= 1) {
		const j = Math.floor(draw(i) * (i + 1));
		const here = tiles[i] ?? 0;
		tiles[i] = tiles[j] ?? 0;
		tiles[j] = here;
	}
	return tiles;
}
