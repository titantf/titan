// How a round of Mines, Plinko or Slide (#6313) is worked out of its seeds. A
// new round and the fairness check both come here, so they cannot disagree.
// The result is a text, because it is part of the hash (./table-fair.ts).
import { minesOrder } from "@hype/contracts/mines-rules";
import { plinkoPath } from "@hype/contracts/plinko-rules";
import { slideResult } from "@hype/contracts/slide-rules";
import type { SoloGame } from "@hype/contracts/solo-rules";
import { roll } from "@hype/db/lib/fair";

/**
 * The 25 tiles in their order (Mines) or the twelve steps (Plinko), with commas
 * between, or the multiplier in hundredths (Slide). Mines and Plinko need more
 * than one draw: each has its own public seed, `<publicSeed>:<i>`.
 */
export function soloResult(
	game: SoloGame,
	serverSeed: string,
	publicSeed: string,
	number: number
): string {
	const draw = (i: number) => roll(serverSeed, `${publicSeed}:${i}`, number);
	switch (game) {
		case "mines":
			return minesOrder(draw).join(",");
		case "plinko":
			return plinkoPath(draw).join(",");
		default:
			return String(slideResult(roll(serverSeed, publicSeed, number)));
	}
}

/** The numbers of a result. */
export const soloNumbers = (result: string): number[] =>
	result.split(",").map(Number);

/** The tiles with a mine: the first ones of the order. */
export const minesLayout = (result: string, mines: number): number[] =>
	soloNumbers(result).slice(0, mines);
