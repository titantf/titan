/// <reference types="bun" />
// Pet expeditions (#3612): what a trip can bring before it leaves, who stays
// home, and what the page shows of a trip that is out or back.
import { describe, expect, test } from "bun:test";
import {
	EXPEDITION_PLACES,
	expeditionPlace,
} from "@hype/contracts/pets/expeditions";
import type { Expedition } from "@hype/contracts/pets/expeditions-api";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import {
	chanceText,
	dayGaveEgg,
	staysHome,
	tripFacts,
	tripPlan,
} from "./expedition-words";
import { MapPicker } from "./map-picker";
import { PastTrip, TripCard, TripResult } from "./trip-card";
import { TripOutlook } from "./trip-outlook";

const HARVEST = expeditionPlace("koth_harvest_final");
const TEAM = [
	{
		mood: "playful",
		stats: { attack: 60, defence: 48, health: 92 },
	} as const,
];

const TRIP: Expedition = {
	chancePct: 65,
	hours: 4,
	id: "6b17c15cc0fdef37b62c0001",
	leftAt: "2026-12-28T12:00:00.000Z",
	pets: [
		{
			colour: "",
			effect: "",
			gender: "female",
			generation: 1,
			name: "Rex",
			rarity: "Rare",
			serial: 7,
			size: 100,
			skin: 0,
			species: 1,
			speciesName: "Seal",
			unusual: null,
		},
	],
	place: "ctf_2fort",
	result: null,
	returnsAt: "2026-12-28T16:00:00.000Z",
};

/** A map picture waits for the covers in markup from the server. */
const MAP_PICTURES = /data-map-picture=/g;

const html = (node: Parameters<typeof renderWithSwitches>[0]) =>
	renderWithSwitches(node, allSwitches(true));

describe("before a trip", () => {
	test("the chance and the pay follow the map, the hours and the team", () => {
		expect(tripPlan(HARVEST, 4, TEAM)).toMatchObject({
			chancePct: 65,
			failed: { credits: 24, xp: 20 },
			good: { credits: 60, xp: 40 },
			need: 20,
		});
		expect(tripPlan(HARVEST, 1, []).chancePct).toBeNull();
	});

	test("both ends show before the pets leave", () => {
		const page = html(
			<TripOutlook place={HARVEST} plan={tripPlan(HARVEST, 4, TEAM)} />
		);
		expect(page).toContain("65% chance that it goes well");
		expect(page).toContain("Goes well");
		expect(page).toContain("Does not");
		expect(page).toContain("Pet Egg");
	});

	test("a day that gave its egg shows no chance for another (#5982)", () => {
		const found = "2026-12-28T09:00:00.000Z";
		const now = new Date("2026-12-28T18:00:00.000Z");
		expect(dayGaveEgg(found, now, 4)).toBe(true);
		expect(dayGaveEgg(found, now, 8)).toBe(false);
		expect(dayGaveEgg(null, now, 4)).toBe(false);
		const plan = tripPlan(HARVEST, 4, TEAM, true);
		expect(plan).toMatchObject({ chancePct: 65, egg: 0 });
		expect(html(<TripOutlook place={HARVEST} plan={plan} />)).toContain(
			"you have the one of that day"
		);
	});

	test("the picker says what else the chance depends on", () => {
		const facts = { level: 1, mood: "playful" } as const;
		expect(tripFacts({ ...facts, name: "Rex" })).toBe("Rex, Playful, Level 1");
		expect(tripFacts({ ...facts, name: "" })).toBe("Playful, Level 1");
	});

	test("a baby stays home", () => {
		const now = new Date("2026-12-28T12:00:00.000Z");
		expect(staysHome({ grownAt: null }, now)).toBeNull();
		expect(staysHome({ grownAt: "2026-12-27T00:00:00.000Z" }, now)).toBeNull();
		expect(staysHome({ grownAt: "2026-12-30T12:00:00.000Z" }, now)).toContain(
			"A baby until"
		);
	});

	test("small chances keep a digit", () => {
		expect(chanceText(0.2497)).toBe("0.2%");
		expect(chanceText(26.2)).toBe("26%");
	});

	test("every map says how hard it is and whom it suits", () => {
		const page = html(
			<MapPicker onPick={() => undefined} picked="ctf_2fort" />
		);
		expect(page).toContain("2Fort");
		expect(page).toContain("Mannhattan");
		expect(page).toContain("Suits");
		expect(page.match(MAP_PICTURES)).toHaveLength(EXPEDITION_PLACES.length);
	});
});

describe("a trip", () => {
	test("that is out shows its pets and can be called back", () => {
		const page = html(
			<TripCard
				now="2026-12-28T13:00:00.000Z"
				onBack={() => undefined}
				trip={TRIP}
			/>
		);
		expect(page).toContain("On the way: 2Fort");
		expect(page).toContain("Rex");
		expect(page).toContain("Call them back");
		expect(page).not.toContain("Collect");
		expect(page.match(MAP_PICTURES)).toHaveLength(1);
	});

	test("one of the last trips keeps the picture of its map", () => {
		const result = { credits: 60, items: [], log: [], success: true, xp: 40 };
		const page = html(<PastTrip trip={{ ...TRIP, result }} />);
		expect(page).toContain("2Fort, 4 hours");
		expect(page.match(MAP_PICTURES)).toHaveLength(1);
	});

	test("that is back shows the log and what they found", () => {
		const page = html(
			<TripResult
				result={{
					credits: 60,
					items: [],
					log: ["Rex reached 2Fort."],
					success: true,
					xp: 40,
				}}
			/>
		);
		expect(page).toContain("Rex reached 2Fort.");
		expect(page).toContain("40 XP for each pet");
	});
});
