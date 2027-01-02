// The words and sums of the expedition page (#3612).
import type { OwnPet } from "@hype/contracts/pets/api";
import { petPower } from "@hype/contracts/pets/battle";
import {
	EXPEDITION_FAILED,
	EXPEDITION_SUCCESS,
	type ExpeditionPlace,
	expeditionChance,
	expeditionFood,
	expeditionPay,
	findChancePct,
	findOneIn,
} from "@hype/contracts/pets/expeditions";
import { petDay } from "@hype/contracts/pets/rest";
import { PET_MOOD_NAMES } from "@hype/contracts/pets/words";

export const hoursText = (hours: number): string =>
	hours === 1 ? "1 hour" : `${hours} hours`;

/** Whole from ten percent up, one digit below it. */
export const chanceText = (pct: number): string =>
	`${pct >= 10 ? Math.round(pct) : Number(pct.toFixed(1))}%`;

/**
 * Under a pet in the picker: what the chance of a trip depends on, next to the
 * bars of its stats.
 */
export const tripFacts = ({
	level,
	mood,
	name,
}: Pick<OwnPet, "level" | "mood" | "name">): string =>
	[name, PET_MOOD_NAMES[mood], `Level ${level}`].filter(Boolean).join(", ");

/** Why this pet stays home, or null. A hungry one can be picked and fed. */
export function staysHome(
	{ grownAt }: Pick<OwnPet, "grownAt">,
	now: Date
): string | null {
	const grown = grownAt ? new Date(grownAt) : null;
	return grown && grown > now ? `A baby until ${petDay(grown)}` : null;
}

/** Whether the UTC day a trip of `hours` ends on gave its one egg already. */
export const dayGaveEgg = (
	eggFoundAt: string | null,
	now: Date,
	hours: number
): boolean =>
	eggFoundAt?.slice(0, 10) ===
	new Date(now.getTime() + hours * 3_600_000).toISOString().slice(0, 10);

export interface TripPlan {
	/** Null until a pet is picked. */
	chancePct: number | null;
	/** The chance in percent when all goes well; 0 when its day gave an egg. */
	egg: number;
	failed: { credits: number; food: number; xp: number };
	good: { credits: number; food: number; xp: number };
	/** Food each pet needs. */
	need: number;
}

/** What a trip can bring; without pets it is counted for one. */
export function tripPlan(
	place: ExpeditionPlace,
	hours: number,
	pets: readonly Pick<OwnPet, "mood" | "stats">[],
	noEgg = false
): TripPlan {
	const count = Math.max(1, pets.length);
	const tries = hours * count;
	const find = (oneIn: number) => findChancePct(findOneIn(oneIn, place), tries);
	const pay = (success: boolean) =>
		expeditionPay(place.level, { hours, pets: count, success });
	return {
		chancePct:
			pets.length > 0
				? expeditionChance(
						place,
						pets.map(({ mood, stats }) => ({ mood, power: petPower(stats) }))
					)
				: null,
		egg: noEgg ? 0 : find(EXPEDITION_SUCCESS.eggOneIn),
		failed: {
			...pay(false),
			food: find(EXPEDITION_FAILED.foodOneIn),
		},
		good: {
			...pay(true),
			food: find(EXPEDITION_SUCCESS.foodOneIn),
		},
		need: expeditionFood(hours),
	};
}
