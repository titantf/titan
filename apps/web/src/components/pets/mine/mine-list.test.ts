/// <reference types="bun" />
// The list of My pets (#4585): its address, filters, order and status lines.
import { expect, test } from "bun:test";
import type { OwnPet } from "@hype/contracts/pets/api";
import type { AwayPet } from "@hype/contracts/pets/mine";

import {
	everyPet,
	isMineFiltered,
	type MineFilters,
	mineHref,
	minePetsFor,
	mineView,
	NO_MINE_FILTERS,
	parseMineFilters,
	sellable,
	speciesOf,
	statusesOf,
	statusLine,
	tripHref,
	tripRefusal,
} from "./mine-list";

const NOW = new Date("2026-12-28T12:00:00.000Z");

const pet = (id: string, more: Partial<OwnPet> = {}): OwnPet =>
	({
		born: "2026-12-20T00:00:00.000Z",
		equipped: false,
		favourite: false,
		food: 80,
		gender: "male",
		id,
		inLoadout: false,
		level: 1,
		name: "",
		rarity: "Common",
		restsUntil: null,
		species: 1,
		speciesName: "Seal",
		unusual: null,
		xp: 0,
		...more,
	}) as OwnPet;

const awayPet = (own: OwnPet, more: Partial<AwayPet> = {}): AwayPet => ({
	listingId: null,
	pet: own,
	place: null,
	priceCents: null,
	until: null,
	where: "sale",
	...more,
});

const REX = pet("rex", { food: 10, level: 5, name: "Rex", xp: 500 });
const OWL = pet("owl", {
	born: "2026-12-27T00:00:00.000Z",
	favourite: true,
	gender: "female",
	rarity: "Mythic",
	species: 8,
	speciesName: "Owl",
	xp: 20,
});
const WORN = pet("worn", {
	equipped: true,
	inLoadout: true,
	level: 2,
	xp: 90,
});
/** Worn by one class, or in a loadout that is not active. */
const OTHER = pet("other", { inLoadout: true });

const ids = (filters: Partial<MineFilters>, away: AwayPet[] = []) =>
	minePetsFor(
		everyPet([REX, OWL, WORN], away),
		{ ...NO_MINE_FILTERS, ...filters },
		NOW
	).map(({ own }) => own.id);

test("the address says what is chosen, and only that", () => {
	expect(mineHref(NO_MINE_FILTERS)).toBe("/pets/mine");
	const filters: MineFilters = {
		favourite: true,
		gender: "female",
		level: "10",
		q: "rex",
		rarity: "Mythic",
		shiny: true,
		sort: "hungry",
		species: "8",
		status: "trip",
		unusual: true,
	};
	const { searchParams } = new URL(mineHref(filters), "https://titan.tf");
	expect(parseMineFilters(Object.fromEntries(searchParams))).toEqual(filters);
	expect(isMineFiltered(filters)).toBe(true);
	expect(isMineFiltered({ ...NO_MINE_FILTERS, sort: "name" })).toBe(false);
});

test("unknown words in the address are left out", () => {
	expect(
		parseMineFilters({
			gender: "x",
			level: "11",
			rarity: "Best",
			sort: "x",
			species: "-1",
			status: "lost",
		})
	).toEqual(NO_MINE_FILTERS);
});

test("search and filters", () => {
	expect(ids({ q: "REX" })).toEqual(["rex"]);
	expect(ids({ q: "owl" })).toEqual(["owl"]);
	expect(ids({ gender: "female" })).toEqual(["owl"]);
	expect(ids({ level: "5" })).toEqual(["rex"]);
	expect(ids({ species: "8" })).toEqual(["owl"]);
	expect(ids({ favourite: true, rarity: "Mythic" })).toEqual(["owl"]);
	expect(ids({ shiny: true })).toEqual([]);
	expect(ids({ status: "worn" })).toEqual(["worn"]);
	expect(ids({ status: "home" })).toEqual(["rex", "owl"]);
});

test("the worn pet leads, and each order holds", () => {
	expect(ids({})).toEqual(["worn", "rex", "owl"]);
	expect(ids({ sort: "low" })).toEqual(["owl", "worn", "rex"]);
	expect(ids({ sort: "newest" })[0]).toBe("owl");
	expect(ids({ sort: "rarest" })).toEqual(["owl", "rex", "worn"]);
	expect(ids({ sort: "hungry" })[0]).toBe("rex");
	expect(ids({ sort: "name" })[0]).toBe("owl");
});

test("a pet that left between two reads is shown once, away", () => {
	const listed = awayPet(REX);
	expect(ids({}, [listed])).toEqual(["worn", "rex", "owl"]);
	expect(ids({ status: "sale" }, [listed])).toEqual(["rex"]);
});

test("no pets is said only when the pets that are away were read too", () => {
	const none = everyPet([], []).length;
	expect(mineView(none, true)).toBe("none");
	expect(mineView(none, false)).toBe("unknown");
	expect(mineView(everyPet([REX], []).length, false)).toBe("list");
	expect(mineView(everyPet([], [awayPet(REX)]).length, true)).toBe("list");
});

test("what a pet does", () => {
	const held = (own: OwnPet) => ({ away: null, own });
	const resting = pet("r", { restsUntil: "2026-12-30T00:00:00.000Z" });
	expect(statusLine(held(REX), NOW)).toEqual({ text: "At home" });
	expect(statusLine(held(WORN), NOW)).toEqual({ text: "Worn" });
	expect(statusLine(held(OTHER), NOW).text).toBe("In one of your loadouts");
	expect(statusesOf(held(OTHER), NOW)).toEqual(["worn"]);
	expect(statusLine(held(resting), NOW).text).toBe("Rests until 30 December");
	expect(statusLine(held({ ...resting, equipped: true }), NOW).text).toBe(
		"Worn, rests until 30 December"
	);
	expect(statusesOf(held(resting), NOW)).toEqual(["home", "resting"]);

	const out = (more: Partial<AwayPet>) =>
		statusLine({ away: awayPet(REX, more), own: REX }, NOW);
	expect(out({})).toEqual({
		href: "/market/mine",
		text: "For sale on the Market",
	});
	expect(
		out({
			listingId: "a1",
			until: "2026-12-28T14:00:00.000Z",
			where: "auction",
		})
	).toEqual({ href: "/market/auctions/a1", text: "In an auction, 2 h left" });
	expect(out({ place: "cp_badlands", where: "stadium" }).href).toBe(
		"/pets/stadiums/cp_badlands"
	);
	expect(
		out({ until: "2026-12-28T15:00:00.000Z", where: "trip" }).text
	).toContain("back in 3 h");
	expect(
		out({ until: "2026-12-28T11:00:00.000Z", where: "trip" }).text
	).toContain("collect the finds");
});

test("an expedition takes three, and favourites and worn pets are not sold", () => {
	expect(tripRefusal(3)).toBeNull();
	expect(tripRefusal(4)).toContain("up to 3 pets");
	expect(tripHref(["a", "b"])).toBe("/pets/expeditions?pet=a&pet=b");
	const { kept, pets } = sellable([REX, OWL, WORN]);
	expect(pets.map(({ id }) => id)).toEqual(["rex"]);
	expect(kept).toContain("2 pets stay with you");
	expect(sellable([REX]).kept).toBeNull();
	expect(sellable([OTHER]).pets).toEqual([]);
});

test("the species menu has only what the player owns, by name", () => {
	expect([...speciesOf(everyPet([REX, OWL], []))]).toEqual([
		["8", "Owl"],
		["1", "Seal"],
	]);
});
