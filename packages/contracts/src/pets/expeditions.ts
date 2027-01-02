// Pet expeditions (#3612): send up to three pets out to a map for some hours.
// The chance and what they can bring back show before they leave; the server
// works the trip out once, when they leave, and pays it once, when their owner
// collects it.

import { CHEST_EGG_WEIGHTS } from "./chest-eggs";
import {
	EXPEDITION_DAILY_FIND,
	type ExpeditionLevel,
	type ExpeditionPlace,
} from "./expedition-places";
import type { PetMood } from "./genes";

export {
	dailyPlaces,
	EXPEDITION_DAILY_FIND,
	EXPEDITION_DAILY_PLACES,
	EXPEDITION_LEVELS,
	EXPEDITION_PLACE_KEYS,
	EXPEDITION_PLACES,
	type ExpeditionLevel,
	type ExpeditionPlace,
	type ExpeditionPlaceKey,
	expeditionPlace,
	openPlaces,
	placeMap,
} from "./expedition-places";

/** The hours a trip can last. */
export const EXPEDITION_HOURS = [1, 4, 8, 12] as const;
export type ExpeditionHours = (typeof EXPEDITION_HOURS)[number];

export const EXPEDITION_MAX_PETS = 3;
/** The trips a player can have out at the same time. */
export const EXPEDITION_MAX_TRIPS = 2;
/** The food each pet uses up in an hour; it must have all of it to leave. */
export const EXPEDITION_FOOD_PER_HOUR = 5;
/** Eggs a player can bring back in one UTC day. */
export const EXPEDITION_EGGS_PER_DAY = 1;

/**
 * Playing on the map the pets visit brings them home sooner (#6995): a minute
 * for each minute of play, up to this part of the trip, in percent.
 */
export const EXPEDITION_PLAY_MAX_PCT = 50;

export const EXPEDITION_MIN_CHANCE = 20;
export const EXPEDITION_MAX_CHANCE = 95;
/** The chance of a team that is just as strong as the map asks for. */
const EVEN_CHANCE = 60;
/** What each pet that suits the map adds to the chance. */
export const EXPEDITION_MOOD_BONUS = 5;

interface LevelRule {
	/** Credits (in cents) each pet brings back for an hour. */
	credits: number;
	/** Which chest's eggs the pets can find here. */
	eggs: keyof typeof CHEST_EGG_WEIGHTS;
	name: string;
	/** The strength (Attack, Defence and Health of the team) for 60%. */
	need: number;
}

export const EXPEDITION_LEVEL_RULES: Record<ExpeditionLevel, LevelRule> = {
	easy: { credits: 15, eggs: "Common", name: "Easy", need: 200 },
	hard: { credits: 40, eggs: "Epic", name: "Hard", need: 750 },
	medium: { credits: 25, eggs: "Rare", name: "Medium", need: 450 },
};

/** What an hour of one pet gives: "one in" for food and eggs. */
export const EXPEDITION_SUCCESS = {
	creditsPct: 100,
	eggOneIn: 400,
	foodOneIn: 40,
	xp: 10,
} as const;
export const EXPEDITION_FAILED = {
	creditsPct: 40,
	eggOneIn: null,
	foodOneIn: 100,
	xp: 5,
} as const;

/** The food a pet needs before a trip of `hours`; the trip uses it up. */
export const expeditionFood = (hours: number): number =>
	hours * EXPEDITION_FOOD_PER_HOUR;

/** How many of these personalities do well at a place. */
export const suitedPets = (
	place: Pick<ExpeditionPlace, "moods">,
	moods: readonly PetMood[]
): number => moods.filter((mood) => place.moods.includes(mood)).length;

/** The chance in percent that a team does well, 20 to 95. */
export function expeditionChance(
	place: Pick<ExpeditionPlace, "level" | "moods">,
	team: readonly { mood: PetMood; power: number }[]
): number {
	const power = team.reduce((sum, pet) => sum + pet.power, 0);
	const { need } = EXPEDITION_LEVEL_RULES[place.level];
	const bonus =
		EXPEDITION_MOOD_BONUS *
		suitedPets(
			place,
			team.map(({ mood }) => mood)
		);
	return Math.min(
		EXPEDITION_MAX_CHANCE,
		Math.max(
			EXPEDITION_MIN_CHANCE,
			Math.round((EVEN_CHANCE * power) / need) + bonus
		)
	);
}

/** What one pet adds to that chance, in tenths of a percent, for a list of pets. */
export const expeditionPetAdds = (
	place: Pick<ExpeditionPlace, "level" | "moods">,
	{ mood, power }: { mood: PetMood; power: number }
): number =>
	Math.round(
		(EVEN_CHANCE * 10 * power) / EXPEDITION_LEVEL_RULES[place.level].need
	) +
	EXPEDITION_MOOD_BONUS * 10 * suitedPets(place, [mood]);

/** The credits (in cents) and pet XP of a trip; they need no luck. */
export function expeditionPay(
	level: ExpeditionLevel,
	{ hours, pets, success }: { hours: number; pets: number; success: boolean }
): { credits: number; xp: number } {
	const rule = success ? EXPEDITION_SUCCESS : EXPEDITION_FAILED;
	return {
		credits: Math.round(
			(EXPEDITION_LEVEL_RULES[level].credits * hours * pets * rule.creditsPct) /
				100
		),
		xp: rule.xp * hours,
	};
}

/** The minutes that play can take off a trip of `hours`. */
export const expeditionPlayMax = (hours: number): number =>
	(hours * 60 * EXPEDITION_PLAY_MAX_PCT) / 100;

/** "One in" for a find at this place: a map of the day has more of them. */
export const findOneIn = (
	oneIn: number,
	{ daily }: Pick<ExpeditionPlace, "daily">
): number => (daily ? oneIn / EXPEDITION_DAILY_FIND : oneIn);

/** The chance in percent of at least one find in `tries`, each "one in". */
export const findChancePct = (oneIn: number, tries: number): number =>
	(1 - (1 - 1 / oneIn) ** tries) * 100;

/** How likely each kind of Pet Egg is at a level, in parts of 1000. */
export const expeditionEggWeights = (level: ExpeditionLevel) =>
	CHEST_EGG_WEIGHTS[EXPEDITION_LEVEL_RULES[level].eggs];

/** The type of the notification that the pets are back. */
export const EXPEDITION_BACK_NOTICE = "pets.expeditionBack";

const TRIPS_PATH = "/pets/expeditions";

/** Where that notification leads; it names the trip, for its Collect button. */
export const expeditionBackHref = (tripId: string): string =>
	`${TRIPS_PATH}?trip=${tripId}`;

/** The trip such a notification is about; null for any other one. */
export function expeditionBackTrip({
	href,
	type,
}: {
	href: string | null;
	type: string;
}): string | null {
	return type === EXPEDITION_BACK_NOTICE
		? new URLSearchParams(href?.split("?")[1]).get("trip")
		: null;
}
