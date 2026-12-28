// A battle of two pets (#3611): turn by turn, from one random source, so the
// server works it out once and the same hits can be watched again. Nothing here
// knows of players, and what a battle costs a pet is up to who starts it.
//
// It is on every page with an item card (./words), so it loads no list.
import type { PetBattleStats } from "./battle-bases";
import type { RandomSource } from "./genes";

/** The three together: what "strongest" sorts by. */
export const petPower = ({ attack, defence, health }: PetBattleStats): number =>
	attack + defence + health;

/** The damage of a plain hit when Attack and Defence are the same. */
const HIT = 18;
/** A hit does this much of it at least, and up to `SWING` more. */
const SWING_FROM = 0.4;
const SWING = 1.2;
/** The chance of a strong hit, in percent, and what it does. */
const STRONG_PCT = 15;
const STRONG_TIMES = 2;
/** After this many hits the pet with more of its Health left wins. */
const HITS_MAX = 60;

export interface PetHit {
	/** Which of the two hits: 0 or 1. */
	by: 0 | 1;
	damage: number;
	/** The Health the other one has left. */
	left: number;
	/** A strong hit. */
	strong: boolean;
}

export interface PetBattle {
	hits: PetHit[];
	winner: 0 | 1;
}

/** One battle; the same source gives the same battle. */
export function petBattle(
	pair: readonly [PetBattleStats, PetBattleStats],
	random: RandomSource
): PetBattle {
	const left: [number, number] = [pair[0].health, pair[1].health];
	const hits: PetHit[] = [];
	let by: 0 | 1 = random() < 0.5 ? 0 : 1;
	while (left[0] > 0 && left[1] > 0 && hits.length < HITS_MAX) {
		const other = by === 0 ? 1 : 0;
		const strong = random() * 100 < STRONG_PCT;
		const swing = SWING_FROM + random() * SWING;
		const plain = (HIT * pair[by].attack * swing) / pair[other].defence;
		const damage = Math.max(1, Math.round(plain * (strong ? STRONG_TIMES : 1)));
		left[other] = Math.max(0, left[other] - damage);
		hits.push({ by, damage, left: left[other], strong });
		by = other;
	}
	const ahead = left[0] * pair[1].health >= left[1] * pair[0].health;
	return { hits, winner: ahead ? 0 : 1 };
}
