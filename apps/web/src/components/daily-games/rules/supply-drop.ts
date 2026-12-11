// Supply Drop: three crates, pick one. Each drop has one small, one good and
// one big haul, in an order only the server knows until the pick.
import type { Rng } from "./rng";
import { shuffled } from "./rng";

export const HAULS = ["small", "good", "big"] as const;
export type Haul = (typeof HAULS)[number];

export const CRATE_COUNT = 3;

/** Server only: what each crate holds. */
export interface SupplyDropSecret {
	crates: Haul[];
}

export interface SupplyDropMove {
	/** 0, 1 or 2. */
	crate: number;
}

/** What the browser may see. Every crate is null until the pick is in. */
export interface SupplyDropBoard {
	crates: (Haul | null)[];
	picked: number | null;
}

export const dealSupplyDrop = (rng: Rng): SupplyDropSecret => ({
	crates: shuffled(rng, HAULS),
});

export const supplyDropLegal = (
	moves: readonly SupplyDropMove[],
	move: SupplyDropMove
): boolean =>
	moves.length === 0 &&
	Number.isInteger(move.crate) &&
	move.crate >= 0 &&
	move.crate < CRATE_COUNT;

/** Outcome: 0 small, 1 good, 2 big. */
export function viewSupplyDrop(
	secret: SupplyDropSecret,
	moves: readonly SupplyDropMove[]
): { board: SupplyDropBoard; done: boolean; outcome: number } {
	const [pick] = moves;
	if (!pick) {
		return {
			board: { crates: secret.crates.map(() => null), picked: null },
			done: false,
			outcome: 0,
		};
	}
	const haul = secret.crates[pick.crate] ?? "small";
	return {
		board: { crates: [...secret.crates], picked: pick.crate },
		done: true,
		outcome: HAULS.indexOf(haul),
	};
}
