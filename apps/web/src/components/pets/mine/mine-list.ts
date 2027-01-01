// The list of My pets (#4585): where each pet is, and the search, filters and
// order <-> the address: `/pets/mine?q=&status=&species=&rarity=&level=&sort=`.
import type { OwnPet } from "@hype/contracts/pets/api";
import {
	EXPEDITION_MAX_PETS,
	expeditionPlace,
} from "@hype/contracts/pets/expeditions";
import { PET_GENDERS, type PetGender } from "@hype/contracts/pets/gender";
import type { PetRarity } from "@hype/contracts/pets/genes";
import type { AwayPet } from "@hype/contracts/pets/mine";
import { isRestingPet, petDay } from "@hype/contracts/pets/rest";

import { durationLabel } from "@/components/supply/format";
import { listHref, type PageSearchParams, paramOf } from "@/lib/search-query";

import { DEX_RARITIES } from "../petdex/dex-list";

export const MY_PETS_PATH = "/pets/mine";

/** One pet of the player, in the bag or somewhere else. */
export interface MyPet {
	/** Where it is; null for a pet in the bag. */
	away: AwayPet | null;
	id: string;
	own: OwnPet;
}
type Placed = Omit<MyPet, "id">;

/** What a pet does, in the order of the menu. */
export const PET_STATUSES = [
	{ label: "At home", value: "home" },
	{ label: "Worn", value: "worn" },
	{ label: "On an expedition", value: "trip" },
	{ label: "In a stadium", value: "stadium" },
	{ label: "Resting after breeding", value: "resting" },
	{ label: "For sale", value: "sale" },
] as const;
export type PetStatus = (typeof PET_STATUSES)[number]["value"];

export const MINE_SORTS = [
	{ label: "Highest level", value: "level" },
	{ label: "Lowest level", value: "low" },
	{ label: "Newest first", value: "newest" },
	{ label: "Oldest first", value: "oldest" },
	{ label: "Name", value: "name" },
	{ label: "Rarest first", value: "rarest" },
	{ label: "Hungriest first", value: "hungry" },
] as const;
export type MineSort = (typeof MINE_SORTS)[number]["value"];

/** Empty strings mean "any". */
export interface MineFilters {
	favourite: boolean;
	gender: PetGender | "";
	/** "1" to "10". */
	level: string;
	q: string;
	rarity: PetRarity | "";
	shiny: boolean;
	sort: MineSort;
	/** The number of the species. */
	species: string;
	status: PetStatus | "";
	unusual: boolean;
}

export const NO_MINE_FILTERS: MineFilters = {
	favourite: false,
	gender: "",
	level: "",
	q: "",
	rarity: "",
	shiny: false,
	sort: "level",
	species: "",
	status: "",
	unusual: false,
};

/** The longest search. */
export const MINE_SEARCH_MAX = 60;

const SPACES = /\s+/g;
const LEVEL = /^(?:[1-9]|10)$/;
const SPECIES = /^[1-9]\d{0,5}$/;

const oneOf = <T extends string>(known: readonly T[], value: string): T | "" =>
	known.find((entry) => entry === value) ?? "";

/** Anything unknown in the address is as if it was not there. */
export function parseMineFilters(params: PageSearchParams): MineFilters {
	const said = (key: string) => paramOf(params, key);
	const matching = (key: string, form: RegExp) =>
		form.test(said(key)) ? said(key) : "";
	return {
		favourite: said("favourite") === "1",
		gender: oneOf(PET_GENDERS, said("gender")),
		level: matching("level", LEVEL),
		q: said("q").replace(SPACES, " ").trim().slice(0, MINE_SEARCH_MAX),
		rarity: oneOf(DEX_RARITIES, said("rarity")),
		shiny: said("shiny") === "1",
		sort:
			MINE_SORTS.find(({ value }) => value === said("sort"))?.value ??
			NO_MINE_FILTERS.sort,
		species: matching("species", SPECIES),
		status: oneOf(
			PET_STATUSES.map(({ value }) => value),
			said("status")
		),
		unusual: said("unusual") === "1",
	};
}

/** My pets with these filters; the defaults are left out. */
export const mineHref = (filters: MineFilters): string =>
	listHref(MY_PETS_PATH, {
		favourite: filters.favourite ? "1" : "",
		gender: filters.gender,
		level: filters.level,
		q: filters.q.trim(),
		rarity: filters.rarity,
		shiny: filters.shiny ? "1" : "",
		sort: filters.sort === NO_MINE_FILTERS.sort ? "" : filters.sort,
		species: filters.species,
		status: filters.status,
		unusual: filters.unusual ? "1" : "",
	});

/** A search or a filter narrows the list (the order does not). */
export const isMineFiltered = (filters: MineFilters): boolean =>
	mineHref({ ...filters, sort: NO_MINE_FILTERS.sort }) !== MY_PETS_PATH;

/**
 * The pets in the bag and the ones away, each once. The two are read apart, so
 * a pet that left between them is in both: then it is away.
 */
export function everyPet(
	held: readonly OwnPet[],
	away: readonly AwayPet[]
): MyPet[] {
	const gone = new Set(away.map(({ pet }) => pet.id));
	return [
		...held.flatMap((own) =>
			gone.has(own.id) ? [] : [{ away: null, id: own.id, own }]
		),
		...away.map((place) => ({ away: place, id: place.pet.id, own: place.pet })),
	];
}

/**
 * What My pets shows. "unknown": no pet at home, and the pets that are away
 * could not be read. The page says that above, not that there are no pets.
 */
export function mineView(
	pets: number,
	awayRead: boolean
): "list" | "none" | "unknown" {
	if (pets > 0) {
		return "list";
	}
	return awayRead ? "none" : "unknown";
}

const rests = ({ restsUntil }: OwnPet, now: Date): boolean =>
	isRestingPet(restsUntil ? new Date(restsUntil) : null, now);

/** Everything that is true of a pet now: a worn pet can rest too. */
export function statusesOf({ away, own }: Placed, now: Date): PetStatus[] {
	const resting: PetStatus[] = rests(own, now) ? ["resting"] : [];
	if (away) {
		return [away.where === "auction" ? "sale" : away.where, ...resting];
	}
	return [own.equipped || own.inLoadout ? "worn" : "home", ...resting];
}

/** One line on what a pet does, and where its owner can see more. */
export interface PetStatusLine {
	href?: string;
	text: string;
}

function awayLine(away: AwayPet, now: Date): PetStatusLine {
	const left = away.until ? Date.parse(away.until) - now.getTime() : null;
	const over = left !== null && left <= 0;
	switch (away.where) {
		case "trip": {
			const to = away.place ? ` to ${expeditionPlace(away.place).name}` : "";
			return {
				href: "/pets/expeditions",
				text:
					left === null || over
						? `Back from the trip${to}, collect the finds`
						: `On a trip${to}, back in ${durationLabel(left)}`,
			};
		}
		case "stadium":
			return {
				href: away.place
					? `/pets/stadiums/${encodeURIComponent(away.place)}`
					: "/pets/stadiums",
				text: "Defends a stadium",
			};
		case "auction":
			return {
				href: `/market/auctions/${away.listingId}`,
				text:
					left === null || over
						? "In an auction that is over"
						: `In an auction, ${durationLabel(left)} left`,
			};
		default:
			return { href: "/market/mine", text: "For sale on the Market" };
	}
}

export function statusLine({ away, own }: Placed, now: Date): PetStatusLine {
	if (away) {
		return awayLine(away, now);
	}
	const rest =
		own.restsUntil && rests(own, now)
			? `rests until ${petDay(new Date(own.restsUntil))}`
			: "";
	if (own.equipped || own.inLoadout) {
		const worn = own.equipped ? "Worn" : "In one of your loadouts";
		return { text: rest ? `${worn}, ${rest}` : worn };
	}
	return {
		text: rest ? `${rest.charAt(0).toUpperCase()}${rest.slice(1)}` : "At home",
	};
}

const shownName = ({ name, speciesName }: OwnPet) => name || speciesName;
const strength = ({ rarity }: OwnPet) => DEX_RARITIES.indexOf(rarity);
const born = (own: OwnPet) => Date.parse(own.born);

type Order = (a: OwnPet, b: OwnPet) => number;
const byLevel: Order = (a, b) => b.xp - a.xp;

const ORDER: Record<MineSort, Order> = {
	hungry: (a, b) => a.food - b.food || byLevel(a, b),
	level: byLevel,
	low: (a, b) => a.xp - b.xp,
	name: (a, b) =>
		shownName(a).localeCompare(shownName(b), "en") || byLevel(a, b),
	newest: (a, b) => born(b) - born(a),
	oldest: (a, b) => born(a) - born(b),
	rarest: (a, b) => strength(b) - strength(a) || byLevel(a, b),
};

/** The pets to show, in order; the worn one leads the normal order. */
export function minePetsFor(
	pets: readonly MyPet[],
	filters: MineFilters,
	now: Date
): MyPet[] {
	const text = filters.q.trim().toLowerCase();
	const wanted = (pet: MyPet) => {
		const { own } = pet;
		return (
			(!filters.favourite || own.favourite) &&
			(!filters.gender || own.gender === filters.gender) &&
			(!filters.level || String(own.level) === filters.level) &&
			(!filters.rarity || own.rarity === filters.rarity) &&
			(!filters.shiny || Boolean(own.shiny)) &&
			(!filters.species || String(own.species) === filters.species) &&
			(!filters.unusual || own.unusual !== null) &&
			(!filters.status || statusesOf(pet, now).includes(filters.status)) &&
			`${own.name}\n${own.speciesName}`.toLowerCase().includes(text)
		);
	};
	const worn = ({ away, own }: MyPet) => (own.equipped && !away ? 1 : 0);
	const order = ORDER[filters.sort];
	return pets
		.filter(wanted)
		.sort(
			(a, b) =>
				(filters.sort === "level" ? worn(b) - worn(a) : 0) ||
				order(a.own, b.own)
		);
}

/** The species the player has, by name, for the menu. */
export function speciesOf(pets: readonly MyPet[]): Map<string, string> {
	const names = pets.map(
		({ own }) => [String(own.species), own.speciesName] as const
	);
	return new Map(names.toSorted(([, a], [, b]) => a.localeCompare(b, "en")));
}

/** Why these pets can't be sent on one expedition, or null. */
export const tripRefusal = (count: number): string | null =>
	count > EXPEDITION_MAX_PETS
		? `One expedition takes up to ${EXPEDITION_MAX_PETS} pets.`
		: null;

/** The expedition page with these pets picked. */
export const tripHref = (ids: readonly string[]): string =>
	`/pets/expeditions?${ids.map((id) => `pet=${id}`).join("&")}`;

/** The picked pets that can go on sale, and why the others stay. */
export function sellable(pets: readonly OwnPet[]) {
	const free = pets.filter(
		({ equipped, favourite, inLoadout }) =>
			!(equipped || favourite || inLoadout)
	);
	const kept = pets.length - free.length;
	return {
		kept:
			kept > 0
				? `${kept === 1 ? "1 pet stays" : `${kept} pets stay`} with you: favourites and worn pets are not sold.`
				: null,
		pets: free,
	};
}
