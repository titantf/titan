/// <reference types="bun" />
// Pet expeditions (#3612): what a trip can bring before it leaves, who stays
// home, and what the page shows of a trip that is out or back.
import { describe, expect, test } from "bun:test";
import {
	dailyPlaces,
	expeditionPlace,
	openPlaces,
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
import { serverOn } from "./place-join";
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
	events: [
		{ at: "2026-12-28T12:00:00.000Z", text: "Rex left for 2Fort." },
		{ at: "2026-12-28T12:50:00.000Z", text: "Rex met a lost robot." },
	],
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
	playedMinutes: 12,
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

	test("a map of the day has twice the finds, and says so", () => {
		const now = new Date("2027-01-02T12:00:00.000Z");
		const [daily] = dailyPlaces(now);
		if (!daily) {
			throw new Error("No map of the day");
		}
		const plan = tripPlan(daily, 4, TEAM);
		const usual = tripPlan({ ...daily, daily: undefined }, 4, TEAM);
		expect(plan.good.food).toBeGreaterThan(1.8 * usual.good.food);
		expect(plan.egg).toBeGreaterThan(1.8 * usual.egg);
		expect(plan.good.credits).toBe(usual.good.credits);
		expect(html(<TripOutlook place={daily} plan={plan} />)).toContain(
			"twice as often"
		);
	});

	test("Join goes to a live server with the map, whatever its version", () => {
		const server = (map: string, more: object = {}) =>
			({
				alias: map,
				connectUrl: "steam://connect/192.0.2.1:27015",
				live: true,
				state: { bots: 0, connecting: 0, map, players: 3, slots: 32 },
				tags: [],
				...more,
			}) as unknown as Parameters<typeof serverOn>[1][number];
		const upward = expeditionPlace("pl_upward");
		const plaza = expeditionPlace("cp_orange_plaza_titan");
		expect(serverOn(upward, [server("pl_upward")])?.alias).toBe("pl_upward");
		expect(
			serverOn(plaza, [server("cp_orange_plaza_titan_v3")])
		).not.toBeNull();
		expect(serverOn(upward, [server("pl_badwater")])).toBeNull();
		expect(serverOn(upward, [server("pl_upward", { live: false })])).toBeNull();
		expect(
			serverOn(upward, [server("pl_upward", { tags: ["idle"] })])
		).toBeNull();
	});

	test("every open map says how hard it is and whom it suits", () => {
		const now = new Date("2027-01-02T12:00:00.000Z");
		const page = html(
			<MapPicker now={now} onPick={() => undefined} picked="ctf_2fort" />
		);
		for (const { name } of openPlaces(now)) {
			expect(page).toContain(name);
		}
		expect(page).toContain("Only today");
		expect(page).toContain("Suits");
		// One more: the picked map, which a phone shows alone.
		expect(page.match(MAP_PICTURES)).toHaveLength(openPlaces(now).length + 1);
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
		expect(page).toContain("Rex met a lost robot.");
		expect(page).toContain("12 of 120 minutes");
		expect(page).not.toContain("Collect");
		expect(page.match(MAP_PICTURES)).toHaveLength(1);
	});

	test("that is back keeps what they found for the press on Collect", () => {
		const result = {
			credits: 60,
			items: [],
			log: ["They won a battle."],
			success: true,
			xp: 40,
		};
		const page = html(
			<TripCard
				now="2026-12-28T17:00:00.000Z"
				onBack={() => undefined}
				trip={{ ...TRIP, result }}
			/>
		);
		expect(page).toContain("Back from 2Fort");
		expect(page).toContain("Collect");
		expect(page).not.toContain("They won a battle.");
		expect(page).not.toContain("Call them back");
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
