// Pet expeditions (#3612): send up to three pets out to a map for some hours.
// The chance and what they can bring back show before they leave; the server
// works the trip out once, when they leave, and pays it once, when their owner
// collects it.

import type { PetFoodKey } from "./care";
import { CHEST_EGG_WEIGHTS } from "./chest-eggs";
import type { PetMood } from "./genes";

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

export const EXPEDITION_MIN_CHANCE = 20;
export const EXPEDITION_MAX_CHANCE = 95;
/** The chance of a team that is just as strong as the map asks for. */
const EVEN_CHANCE = 60;
/** What each pet that suits the map adds to the chance. */
export const EXPEDITION_MOOD_BONUS = 5;

export const EXPEDITION_LEVELS = ["easy", "medium", "hard"] as const;
export type ExpeditionLevel = (typeof EXPEDITION_LEVELS)[number];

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

export interface ExpeditionPlace {
	/** The food pets can find here. */
	food: PetFoodKey;
	key: string;
	level: ExpeditionLevel;
	/** The personalities that do well here. */
	moods: readonly PetMood[];
	name: string;
}

export const EXPEDITION_PLACE_KEYS = [
	"ctf_2fort",
	"koth_harvest_final",
	"koth_sawmill",
	"pl_badwater",
	"cp_dustbowl",
	"koth_viaduct",
	"pl_upward",
	"mvm_rottenburg",
	"mvm_mannhattan",
] as const;
export type ExpeditionPlaceKey = (typeof EXPEDITION_PLACE_KEYS)[number];

export const EXPEDITION_PLACES: readonly (ExpeditionPlace & {
	key: ExpeditionPlaceKey;
})[] = [
	{
		food: "sandvich",
		key: "ctf_2fort",
		level: "easy",
		moods: ["calm", "lazy"],
		name: "2Fort",
	},
	{
		food: "banana",
		key: "koth_harvest_final",
		level: "easy",
		moods: ["playful", "shy"],
		name: "Harvest",
	},
	{
		food: "bread",
		key: "koth_sawmill",
		level: "easy",
		moods: ["curious", "calm"],
		name: "Sawmill",
	},
	{
		food: "steak",
		key: "pl_badwater",
		level: "medium",
		moods: ["brave", "playful"],
		name: "Badwater Basin",
	},
	{
		food: "dalokohs",
		key: "cp_dustbowl",
		level: "medium",
		moods: ["brave", "curious"],
		name: "Dustbowl",
	},
	{
		food: "fishcake",
		key: "koth_viaduct",
		level: "medium",
		moods: ["lazy", "shy"],
		name: "Viaduct",
	},
	{
		food: "steak",
		key: "pl_upward",
		level: "hard",
		moods: ["curious", "lazy"],
		name: "Upward",
	},
	{
		food: "robo_sandvich",
		key: "mvm_rottenburg",
		level: "hard",
		moods: ["calm", "brave"],
		name: "Rottenburg",
	},
	{
		food: "robo_sandvich",
		key: "mvm_mannhattan",
		level: "hard",
		moods: ["playful", "shy"],
		name: "Mannhattan",
	},
];

const PLACE_BY_KEY = new Map<string, (typeof EXPEDITION_PLACES)[number]>(
	EXPEDITION_PLACES.map((place) => [place.key, place])
);

export function expeditionPlace(key: string) {
	const place = PLACE_BY_KEY.get(key);
	if (!place) {
		throw new Error(`No expedition map "${key}"`);
	}
	return place;
}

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

/** The chance in percent of at least one find in `tries`, each "one in". */
export const findChancePct = (oneIn: number, tries: number): number =>
	(1 - (1 - 1 / oneIn) ** tries) * 100;

/** How likely each kind of Pet Egg is at a level, in parts of 1000. */
export const expeditionEggWeights = (level: ExpeditionLevel) =>
	CHEST_EGG_WEIGHTS[EXPEDITION_LEVEL_RULES[level].eggs];
