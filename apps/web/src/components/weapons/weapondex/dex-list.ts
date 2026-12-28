// The list of the Weapondex (#4586): what a card says, and the search, filters
// and order <-> the address:
// `/weapons?q=&class=&slot=&tier=&source=&map=&mission=&robot=&found=&sort=`.
import type { RobotClass, WeaponSlot } from "@hype/contracts/mvm/robot-loadout";
import type { RandomWeaponTier } from "@hype/contracts/random-weapons";
import { foldText } from "@hype/contracts/search-rank";
import {
	WEAPON_SOURCES,
	WEAPONDEX_PATH,
	type WeaponDexCard,
	type WeaponPlace,
	type WeaponSource,
} from "@hype/contracts/weapons/dex";

import { CLASSES, classTitle } from "@/components/tf2/classes";
import {
	cutWords,
	listHref,
	type PageSearchParams,
	paramOf,
} from "@/lib/search-query";

export const WEAPON_CLASSES: readonly RobotClass[] = CLASSES.map(
	({ id }) => id
);

/**
 * In TF2's order. Written here: the contract that has it also reads missions,
 * and a page of the website must not load that.
 */
export const DEX_SLOTS: readonly WeaponSlot[] = [
	"primary",
	"secondary",
	"melee",
	"building",
	"pda",
	"pda2",
];

export const SLOT_NAMES: Readonly<Record<WeaponSlot, string>> = {
	building: "Building",
	melee: "Melee",
	pda: "PDA",
	pda2: "Watch or second PDA",
	primary: "Primary",
	secondary: "Secondary",
};

/** The plainest first. Its contract comes with zod, so it is written here. */
export const DEX_TIERS: readonly RandomWeaponTier[] = [
	"base",
	"mythic",
	"exotic",
];

export const TIER_NAMES: Readonly<Record<RandomWeaponTier, string>> = {
	base: "Base",
	exotic: "Exotic",
	mythic: "Mythic",
};

export const SOURCE_NAMES: Readonly<Record<WeaponSource, string>> = {
	finds: "Finds and chests",
	robots: "Mission robots",
};

export const WEAPON_SORTS = [
	{ label: "Number", value: "number" },
	{ label: "Name", value: "name" },
	{ label: "Most missions", value: "missions" },
] as const;
export type WeaponSort = (typeof WEAPON_SORTS)[number]["value"];

/** Empty strings mean "any". */
export interface WeaponFilters {
	cls: RobotClass | "";
	found: "" | "no" | "yes";
	/** The `id` of a map with missions. */
	map: string;
	/** The `id` of a mission. */
	mission: string;
	q: string;
	/** The name of a robot. */
	robot: string;
	slot: WeaponSlot | "";
	sort: WeaponSort;
	source: WeaponSource | "";
	tier: RandomWeaponTier | "";
}

export const NO_WEAPON_FILTERS: WeaponFilters = {
	cls: "",
	found: "",
	map: "",
	mission: "",
	q: "",
	robot: "",
	slot: "",
	sort: "number",
	source: "",
	tier: "",
};

/** The longest search. */
export const WEAPON_SEARCH_MAX = 60;
/** The longest map, mission or robot of an address. */
const PLACE_MAX = 120;

const SPACES = /\s+/g;
/** "18", "018" and "#018" ask for number 18. */
const NUMBER = /^#?0*(\d{1,6})$/;

/** The one of `known` that a param says, or "". */
const oneOf = <T extends string>(known: readonly T[], value: string): T | "" =>
	known.find((entry) => entry === value) ?? "";

/** Anything unknown in the address is as if it was not there. */
export function parseWeaponFilters(params: PageSearchParams): WeaponFilters {
	const words = (key: string, max: number) =>
		cutWords(paramOf(params, key).replace(SPACES, " ").trim(), max);
	return {
		cls: oneOf(WEAPON_CLASSES, paramOf(params, "class")),
		found: oneOf(["no", "yes"], paramOf(params, "found")),
		map: words("map", PLACE_MAX),
		mission: words("mission", PLACE_MAX),
		q: words("q", WEAPON_SEARCH_MAX),
		robot: words("robot", PLACE_MAX),
		slot: oneOf(DEX_SLOTS, paramOf(params, "slot")),
		sort:
			WEAPON_SORTS.find(({ value }) => value === paramOf(params, "sort"))
				?.value ?? NO_WEAPON_FILTERS.sort,
		source: oneOf(WEAPON_SOURCES, paramOf(params, "source")),
		tier: oneOf(DEX_TIERS, paramOf(params, "tier")),
	};
}

/** The Weapondex with these filters; the defaults are left out. */
export const weapondexHref = (filters: WeaponFilters): string =>
	listHref<string>(WEAPONDEX_PATH, {
		class: filters.cls,
		found: filters.found,
		map: filters.map,
		mission: filters.mission,
		q: filters.q.trim(),
		robot: filters.robot,
		slot: filters.slot,
		sort: filters.sort === NO_WEAPON_FILTERS.sort ? "" : filters.sort,
		source: filters.source,
		tier: filters.tier,
	});

/** A search or a filter narrows the list (the order does not). */
export const isWeapondexFiltered = (filters: WeaponFilters): boolean =>
	weapondexHref({ ...filters, sort: NO_WEAPON_FILTERS.sort }) !==
	WEAPONDEX_PATH;

/** What the server is asked about the robots; null without such a filter. */
export const carriedQuery = ({ map, mission, robot }: WeaponFilters) =>
	map || mission || robot
		? { map: map || null, mission: mission || null, robot: robot || null }
		: null;

/**
 * Every word that is typed is in the name, whatever its accents and signs:
 * "mor" finds "Claidheamh Mòr", "capper" finds "C.A.P.P.E.R".
 */
export function nameHas(name: string, typed: string): boolean {
	const text = foldText(typed);
	if (!text) {
		return !typed.trim();
	}
	const own = foldText(name);
	const words = text.split(" ");
	return (
		words.every((word) => own.includes(word)) ||
		own.replaceAll(" ", "").includes(words.join(""))
	);
}

/** By its name, or by its number. */
export const matchesWeapon = (
	{ id, name }: Pick<WeaponDexCard, "id" | "name">,
	search: string
): boolean =>
	nameHas(name, search) || Number(NUMBER.exec(search.trim())?.[1]) === id;

const byNumber = (a: WeaponDexCard, b: WeaponDexCard) => a.id - b.id;

const ORDER: Record<
	WeaponSort,
	(a: WeaponDexCard, b: WeaponDexCard) => number
> = {
	missions: (a, b) =>
		(b.robots?.missions ?? 0) - (a.robots?.missions ?? 0) || byNumber(a, b),
	name: (a, b) => a.name.localeCompare(b.name, "en"),
	number: byNumber,
};

/** One of its places is of the class and slot asked for. */
const hasPlace = (
	places: readonly WeaponPlace[],
	{ cls, slot }: WeaponFilters
) =>
	!(cls || slot) ||
	places.some(
		(place) => (!cls || place.cls === cls) && (!slot || place.slot === slot)
	);

/** What nobody can get is not "not found yet". */
function foundFits(
	{ id, obtainable }: WeaponDexCard,
	found: WeaponFilters["found"],
	mine: ReadonlySet<number> | null
): boolean {
	if (!(found && mine)) {
		return true;
	}
	return found === "yes" ? mine.has(id) : obtainable && !mine.has(id);
}

/**
 * The weapons to show, in order. `mine` has the numbers the viewer has found;
 * without it (signed out, or not read yet) that filter is off. `carried` has
 * the numbers for the map, mission and robot; null while none is picked.
 */
export function weaponCardsFor(
	cards: readonly WeaponDexCard[],
	filters: WeaponFilters,
	{
		carried,
		mine,
	}: {
		carried: ReadonlySet<number> | null;
		mine: ReadonlySet<number> | null;
	}
): WeaponDexCard[] {
	const { found, q, sort, source, tier } = filters;
	const wanted = (card: WeaponDexCard) =>
		(!carried || carried.has(card.id)) &&
		(!source || card.sources.includes(source)) &&
		(!tier || card.tiers.includes(tier)) &&
		hasPlace(card.places, filters) &&
		foundFits(card, found, mine) &&
		matchesWeapon(card, q);
	return cards.filter(wanted).sort(ORDER[sort]);
}

/** "x of y found": only of the weapons a player can get. */
export function foundProgress(
	cards: readonly WeaponDexCard[],
	mine: ReadonlySet<number>
): { found: number; total: number } {
	const real = cards.filter(({ obtainable }) => obtainable);
	return {
		found: real.filter(({ id }) => mine.has(id)).length,
		total: real.length,
	};
}

/** Who carries it, a line for each slot: "Secondary: Soldier, Pyro". */
export function placeLines(places: readonly WeaponPlace[]): string[] {
	return DEX_SLOTS.flatMap((slot) => {
		const classes = WEAPON_CLASSES.filter((cls) =>
			places.some((place) => place.cls === cls && place.slot === slot)
		);
		if (classes.length === 0) {
			return [];
		}
		const who =
			classes.length === WEAPON_CLASSES.length
				? "All classes"
				: classes.map(classTitle).join(", ");
		return [`${SLOT_NAMES[slot]}: ${who}`];
	});
}

/** One row of a picker with a search box. */
export interface PickRow {
	id: string;
	name: string;
	/** A quiet line after the name. */
	note?: string;
}

/** Most rows a picker draws; a search finds the others. */
export const PICK_ROWS_MAX = 100;

/** The rows that have what is typed, and how many more there are. */
export function pickRows(
	rows: readonly PickRow[],
	typed: string
): { more: number; rows: PickRow[] } {
	const fits = rows.filter(({ name, note }) =>
		nameHas(note ? `${name} ${note}` : name, typed)
	);
	return {
		more: Math.max(0, fits.length - PICK_ROWS_MAX),
		rows: fits.slice(0, PICK_ROWS_MAX),
	};
}
