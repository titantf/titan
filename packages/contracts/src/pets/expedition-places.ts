// The maps of pet expeditions (#3612): nine that are always open and, since
// #6995, three that change every UTC day and have the better finds. The maps of
// the day are ones our servers play, so their players can join their pets.
import type { PetFoodKey } from "./care";
import type { PetMood } from "./genes";

const DAY_MS = 86_400_000;

export const EXPEDITION_LEVELS = ["easy", "medium", "hard"] as const;
export type ExpeditionLevel = (typeof EXPEDITION_LEVELS)[number];

/** How many times as often food and eggs are found on a map of the day. */
export const EXPEDITION_DAILY_FIND = 2;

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
	"cp_orange_plaza_titan",
	"vsh_hakurei_shrine",
	"mvm_skullcove",
	"bowl_alley",
	"vsh_manncohq",
	"mvm_ghost_town",
	"cp_degrootkeep",
	"mvm_coaltown",
	"mvm_hellburg",
	"cp_orange_transport",
	"vsh_2fortdesk",
	"mvm_on_titan",
	"vsh_skyhigh_resort",
	"mvm_decoy",
	"mvm_bigrock",
] as const;
export type ExpeditionPlaceKey = (typeof EXPEDITION_PLACE_KEYS)[number];

export interface ExpeditionPlace {
	/** Open on its own days only, with the better finds. */
	daily?: true;
	/** The food pets can find here. */
	food: PetFoodKey;
	key: ExpeditionPlaceKey;
	level: ExpeditionLevel;
	/** The map's file, for its picture, where the key is not the whole name. */
	map?: string;
	/** The personalities that do well here. */
	moods: readonly PetMood[];
	name: string;
}

/** The maps that are always open. */
export const EXPEDITION_PLACES: readonly ExpeditionPlace[] = [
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

/** The maps of the day: one row a day, then from the first again. */
export const EXPEDITION_DAILY_PLACES: readonly (readonly ExpeditionPlace[])[] =
	[
		[
			{
				daily: true,
				food: "dalokohs",
				key: "cp_orange_plaza_titan",
				level: "easy",
				map: "cp_orange_plaza_titan_v2e",
				moods: ["playful", "curious"],
				name: "Orange Plaza",
			},
			{
				daily: true,
				food: "fishcake",
				key: "vsh_hakurei_shrine",
				level: "medium",
				map: "vsh_hakurei_shrine_v3",
				moods: ["calm", "shy"],
				name: "Hakurei Shrine",
			},
			{
				daily: true,
				food: "robo_sandvich",
				key: "mvm_skullcove",
				level: "hard",
				moods: ["brave", "lazy"],
				name: "Skull Cove",
			},
		],
		[
			{
				daily: true,
				food: "sandvich",
				key: "bowl_alley",
				level: "easy",
				map: "bowl_alley_rc1",
				moods: ["playful", "lazy"],
				name: "Bowl Alley",
			},
			{
				daily: true,
				food: "steak",
				key: "vsh_manncohq",
				level: "medium",
				map: "vsh_manncohq_v14",
				moods: ["brave", "calm"],
				name: "Mann Co. HQ",
			},
			{
				daily: true,
				food: "robo_sandvich",
				key: "mvm_ghost_town",
				level: "hard",
				moods: ["shy", "curious"],
				name: "Ghost Town",
			},
		],
		[
			{
				daily: true,
				food: "steak",
				key: "cp_degrootkeep",
				level: "easy",
				moods: ["brave", "shy"],
				name: "DeGroot Keep",
			},
			{
				daily: true,
				food: "dalokohs",
				key: "mvm_coaltown",
				level: "medium",
				moods: ["calm", "curious"],
				name: "Coal Town",
			},
			{
				daily: true,
				food: "robo_sandvich",
				key: "mvm_hellburg",
				level: "hard",
				moods: ["playful", "lazy"],
				name: "Hellburg",
			},
		],
		[
			{
				daily: true,
				food: "banana",
				key: "cp_orange_transport",
				level: "easy",
				map: "cp_orange_transport_alpha3b",
				moods: ["curious", "lazy"],
				name: "Orange Transport",
			},
			{
				daily: true,
				food: "sandvich",
				key: "vsh_2fortdesk",
				level: "medium",
				map: "vsh_2fortdesk_v8",
				moods: ["playful", "shy"],
				name: "2Fort Desk",
			},
			{
				daily: true,
				food: "robo_sandvich",
				key: "mvm_on_titan",
				level: "hard",
				moods: ["brave", "calm"],
				name: "On Titan",
			},
		],
		[
			{
				daily: true,
				food: "fishcake",
				key: "vsh_skyhigh_resort",
				level: "easy",
				map: "vsh_skyhigh_resort_b8",
				moods: ["calm", "playful"],
				name: "Skyhigh Resort",
			},
			{
				daily: true,
				food: "bread",
				key: "mvm_decoy",
				level: "medium",
				moods: ["curious", "brave"],
				name: "Decoy",
			},
			{
				daily: true,
				food: "robo_sandvich",
				key: "mvm_bigrock",
				level: "hard",
				moods: ["lazy", "shy"],
				name: "Big Rock",
			},
		],
	];

const PLACE_BY_KEY = new Map<string, ExpeditionPlace>(
	[...EXPEDITION_PLACES, ...EXPEDITION_DAILY_PLACES.flat()].map((place) => [
		place.key,
		place,
	])
);

/** A map by its key, open today or not: pets can still be out on yesterday's. */
export function expeditionPlace(key: string): ExpeditionPlace {
	const place = PLACE_BY_KEY.get(key);
	if (!place) {
		throw new Error(`No expedition map "${key}"`);
	}
	return place;
}

/** The maps of the UTC day `now` is in. */
export const dailyPlaces = (now: Date): readonly ExpeditionPlace[] =>
	EXPEDITION_DAILY_PLACES[
		Math.floor(now.getTime() / DAY_MS) % EXPEDITION_DAILY_PLACES.length
	] ?? [];

/** Every map pets can leave for at `now`, those of the day first. */
export const openPlaces = (now: Date): readonly ExpeditionPlace[] => [
	...dailyPlaces(now),
	...EXPEDITION_PLACES,
];

/** The file name of its map: what its picture and the servers go by. */
export const placeMap = ({
	key,
	map,
}: Pick<ExpeditionPlace, "key" | "map">): string => map ?? key;
