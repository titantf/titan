// Stray pets (#3610): now and then a pet without an owner turns up on a game
// server, and whoever feeds it may win it over. One in three is a pet a player
// released. Every number here is on the issue and in the docs (economy/pets), and
// a server test keeps the docs the same. Strays give no eggs and no credits.
import { type MapMode, modeOfMap } from "../maps-limits";
import { EGG_SPECIES_IDS } from "./egg-pools";
import { PET_EGG_KEYS } from "./eggs";
import { PET_RARITIES, type PetRarity, type PetRarityOdds } from "./genes";

/** A server gets one after this much active play of its players together. */
export const STRAY_PLAY_HOURS = { max: 9, min: 3 } as const;

/** Active play until the next try when no safe place was found for one. */
export const STRAY_RETRY_HOURS = 1;

/** How long it stays. */
export const STRAY_MINUTES = 4;

/** Pets one player can win over on a UTC day, strays and released ones together. */
export const STRAYS_PER_DAY = 2;

/** One turn in this many is a released pet, while some wait for a home. */
export const STRAY_RELEASED_ONE_IN = 3;

/** The rarity of a stray, out of 1000. */
export const STRAY_RARITY_ODDS: PetRarityOdds = {
	Common: 700,
	Epic: 12,
	Legendary: 2,
	Mythic: 1,
	Rare: 65,
	Uncommon: 220,
};

/** Percent that one meal wins it over; its favourite food counts double. */
export const STRAY_WIN_PCT: Readonly<Record<PetRarity, number>> = {
	Common: 60,
	Epic: 20,
	Legendary: 12,
	Mythic: 8,
	Rare: 30,
	Uncommon: 45,
};

/** Percent that a stray runs off after a meal that did not win it over. A released pet stays. */
export const STRAY_RUN_PCT: Readonly<Record<PetRarity, number>> = {
	Common: 0,
	Epic: 15,
	Legendary: 20,
	Mythic: 25,
	Rare: 10,
	Uncommon: 0,
};

export const strayWinPct = (rarity: PetRarity, favourite: boolean): number =>
	Math.min(100, STRAY_WIN_PCT[rarity] * (favourite ? 2 : 1));

/** The only maps some species turn up on. */
interface StrayHome {
	at: (map: string, mode: MapMode) => boolean;
	/** For the docs and the Petdex: "Only on …". */
	label: string;
	species: readonly number[];
}

/** Valve calls its winter maps `_event` too. */
const WINTER =
	/chilly|christmas|coal_event|coldfront|frost|frozen|krampus|smissmas|snow|winter|wutville|xmas/u;
const HALLOWEEN =
	/_event|ghost|graveyard|halloween|haunt|helltower|pumpkin|slasher|spook/u;

const isWinter = (map: string): boolean => WINTER.test(map);
const isHalloween = (map: string): boolean =>
	HALLOWEEN.test(map) && !isWinter(map);

export const STRAY_HOMES: readonly StrayHome[] = [
	{
		at: (_, mode) => mode === "mvm",
		label: "Mann vs. Machine maps",
		species: [
			41, 93, 94, 95, 96, 97, 98, 99, 100, 104, 105, 106, 107, 108, 109, 110,
			111, 112, 113, 114, 115, 116, 117, 156,
		],
	},
	{
		at: isHalloween,
		label: "Halloween maps",
		species: [
			13, 14, 15, 36, 37, 39, 40, 44, 76, 79, 80, 89, 90, 91, 92, 118, 153, 157,
			158,
		],
	},
	{
		at: (map, mode) => mode === "zi" || mode === "zombies" || isHalloween(map),
		label: "zombie and Halloween maps",
		species: [32, 33, 34, 35],
	},
	{ at: isWinter, label: "winter maps", species: [11, 43, 55, 83] },
	{
		at: (map) => map.includes("degroot"),
		label: "Medieval maps",
		species: [85],
	},
	{
		at: (_, mode) => mode === "pass",
		label: "PASS Time maps",
		species: [143],
	},
];

const HOME_OF: ReadonlyMap<number, StrayHome> = new Map(
	STRAY_HOMES.flatMap((home) => home.species.map((id) => [id, home] as const))
);

/** The only maps this species turns up on, in words; null: on any map. */
export const strayHome = (species: number): string | null =>
	HOME_OF.get(species)?.label ?? null;

/** A species comes this much more often on its own maps than one that lives anywhere. */
const HOME_WEIGHT = 4;

/** No pets in Slender Fortress: one would give away where a player hides. */
export const hasStrays = (map: string): boolean => modeOfMap(map) !== "slender";

/**
 * How often each species of a rarity turns up on `map`; those that never do are
 * left out. A rarity has the species of the egg of its rank (./egg-pools).
 */
export function straySpecies(
	rarity: PetRarity,
	map: string
): { species: number; weight: number }[] {
	const egg = PET_EGG_KEYS[PET_RARITIES.indexOf(rarity)] ?? "common";
	const name = map.toLowerCase();
	const mode = modeOfMap(name);
	return EGG_SPECIES_IDS[egg].flatMap((species) => {
		const home = HOME_OF.get(species);
		if (!home) {
			return [{ species, weight: 1 }];
		}
		return home.at(name, mode) ? [{ species, weight: HOME_WEIGHT }] : [];
	});
}
