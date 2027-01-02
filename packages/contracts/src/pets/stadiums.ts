// Pet stadiums (#3613): every map in the rotation has one. A guild holds it with
// up to five pets of different members, a player without a guild with one pet. The
// pets earn credits for each full hour, get hungry, and fight whoever comes for
// the place. The server works all of it out; the site only shows it.
import { type PetBattle, petBattle } from "./battle";
import type { PetBattleStats } from "./battle-bases";
import type { RandomSource } from "./genes";

export const STADIUM = {
	/** After losing a stadium its holder cannot come back for this long. */
	barredHours: 2,
	/** What the stadium of the day pays, times the usual pay. */
	dayMapPay: 2,
	/** The pets one player sends into a battle, at most. */
	challengePets: 3,
	/** What a player's pets earn in one UTC day, in cents, all stadiums together. */
	dayCents: 500,
	/** The food a battle costs each pet that fought in it. */
	foodPerFight: 15,
	/** A pet uses up 1 food in this many minutes. */
	foodMinutes: 15,
	/** The food a pet needs to go in or to fight for one. */
	foodToEnter: 30,
	/** The pets of a guild in one stadium, each of another member. */
	guildPets: 5,
	guildStadiums: 5,
	/** A pet comes home after this many days at the latest. */
	maxDays: 3,
	/** Nobody can challenge a new holder for this long. */
	protectedMinutes: 30,
	soloPets: 1,
	soloStadiums: 2,
} as const;

/** A pet's pay for a full hour, in cents: more each hour it stays. */
export const STADIUM_PAY = { first: 10, more: 2, most: 30 } as const;

const MINUTE_MS = 60_000;
export const STADIUM_HOUR_MS = 60 * MINUTE_MS;
const FOOD_MS = STADIUM.foodMinutes * MINUTE_MS;
const STAY_MS = STADIUM.maxDays * 24 * STADIUM_HOUR_MS;

/** A key of `kind:id`: a guild, or a player on their own. */
export type StadiumHolderKind = "guild" | "user";

/** How many pets and stadiums a holder can have. */
export const stadiumLimits = (kind: StadiumHolderKind) =>
	kind === "guild"
		? { pets: STADIUM.guildPets, stadiums: STADIUM.guildStadiums }
		: { pets: STADIUM.soloPets, stadiums: STADIUM.soloStadiums };

/** The food a pet that had `food` at `since` has at `now`. */
export const stadiumFood = (food: number, since: Date, now: Date): number =>
	Math.max(
		0,
		food - Math.floor(Math.max(0, now.getTime() - since.getTime()) / FOOD_MS)
	);

/** When a pet goes home by itself: no food left, or it stayed long enough. */
export const stadiumHomeAt = ({
	food,
	foodAt,
	placedAt,
}: {
	food: number;
	foodAt: Date;
	placedAt: Date;
}): Date =>
	new Date(
		Math.min(foodAt.getTime() + food * FOOD_MS, placedAt.getTime() + STAY_MS)
	);

/** What the full hours after `from` up to `to` pay one pet, in cents. */
export function stadiumPay(from: number, to: number): number {
	let cents = 0;
	for (let hour = from; hour < to; hour += 1) {
		cents += Math.min(
			STADIUM_PAY.most,
			STADIUM_PAY.first + hour * STADIUM_PAY.more
		);
	}
	return cents;
}

/** How strong a pet is with this food, in percent: half of it when it is empty. */
export const stadiumStrengthPct = (food: number): number =>
	50 + Math.floor(Math.min(100, Math.max(0, food)) / 2);

/** The stats a pet fights with: a hungry one is weaker. */
export function stadiumStats(
	{ attack, defence, health }: PetBattleStats,
	food: number
): PetBattleStats {
	const pct = stadiumStrengthPct(food);
	const weaker = (stat: number) => Math.max(1, Math.round((stat * pct) / 100));
	return {
		attack: weaker(attack),
		defence: weaker(defence),
		health: weaker(health),
	};
}

export interface StadiumRound {
	/** Which of the challengers, from 0. */
	challenger: number;
	/** Which of the defenders, from 0. */
	defender: number;
	/** The Health the winner goes on with. */
	healthLeft: number;
	/** The challenger's pet won this one. */
	won: boolean;
}

export interface StadiumBattle {
	rounds: StadiumRound[];
	/** The challenger won the stadium. */
	won: boolean;
}

/** The Health the winner of a battle has left; never none. */
function healthLeft({ hits, winner }: PetBattle, started: number): number {
	const last = hits.findLast((hit) => hit.by !== winner);
	return Math.max(1, last ? last.left : started);
}

/**
 * The pets of both sides one after another, in this order. The winner of a round
 * goes on with the Health it has left; the side without pets has lost.
 */
export function stadiumBattle(
	challengers: readonly PetBattleStats[],
	defenders: readonly PetBattleStats[],
	random: RandomSource
): StadiumBattle {
	const rounds: StadiumRound[] = [];
	const [mine, theirs] = [[...challengers], [...defenders]];
	let [challenger, defender] = [0, 0];
	for (;;) {
		const [a, b] = [mine[challenger], theirs[defender]];
		if (!(a && b)) {
			return { rounds, won: b === undefined };
		}
		const battle = petBattle([a, b], random);
		const won = battle.winner === 0;
		const left = healthLeft(battle, won ? a.health : b.health);
		rounds.push({ challenger, defender, healthLeft: left, won });
		if (won) {
			mine[challenger] = { ...a, health: left };
			defender += 1;
		} else {
			theirs[defender] = { ...b, health: left };
			challenger += 1;
		}
	}
}
