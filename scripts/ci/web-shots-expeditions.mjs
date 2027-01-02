// Test data of pet expeditions (#3612) for the Web shots workflow: the same
// made-up player with 26 pets as for breeding.
// - "expeditions": /pets/expeditions with nobody out, "Send" starts a trip,
// - "expeditions-away": one trip is out, and one place is free,
// - "expeditions-back": two trips, one of them back; "Collect" pays it.
// Writes are answered here and never reach titan.tf.

import { breedingSets, petAt } from "./web-shots-breeding.mjs";
import { incubatorSets } from "./web-shots-incubator.mjs";
import { myPetsSets } from "./web-shots-my-pets.mjs";
import { SANDVICH } from "./web-shots-pets.mjs";
import { signedInPage } from "./web-shots-signed-in.mjs";

const PAGE = "/pets/expeditions";
const API = "/api/pets/expeditions";
const HOUR_MS = 3_600_000;
const SEND = /^\/api\/pets\/expeditions$/;
const END = /^\/api\/pets\/expeditions\/([\w-]+)\/(collect|call-back)$/;
const FEED = /^\/api\/pets\/([\w-]+)\/feed$/;
/** The words after the page's own address in the card's props. */
const CALLBACK =
	/(\\"callbackURL\\":\\")\/pets\/expeditions(?:\?pet=([0-9a-f]{24}))?\\"/;

const RESULT = {
	credits: 480,
	items: [{ count: 1, item: SANDVICH.item }],
	log: [
		"Sir Sparkles, Waddles and Seal reached Badwater Basin.",
		"They met a wild Yeti and won the battle.",
		"They found something behind the last checkpoint.",
	],
	success: true,
	xp: 80,
};

const tripOf = (id, pets, { hours, left, place }) => ({
	chancePct: 72,
	hours,
	id,
	leftAt: new Date(Date.now() - (hours - left) * HOUR_MS).toISOString(),
	pets: pets.map(({ own }) => ({
		colour: own.colour,
		effect: own.effect,
		gender: own.gender,
		generation: own.generation,
		name: own.name,
		rarity: own.rarity,
		serial: own.serial,
		size: own.size,
		skin: own.skin,
		species: own.species,
		speciesName: own.speciesName,
		unusual: own.unusual,
	})),
	place,
	result: left > 0 ? null : RESULT,
	returnsAt: new Date(Date.now() + left * HOUR_MS).toISOString(),
});

/** Puts the expedition part, with the pet of the address, on the page. */
const expeditionPage = async (html) => {
	const pet = CALLBACK.exec(html)?.[2];
	const page = await signedInPage(
		PAGE,
		"ExpeditionsView"
	)(html.replace(CALLBACK, `$1${PAGE}\\"`));
	return page.replace(
		CALLBACK,
		`$1${PAGE}\\",\\"petIds\\":[${pet ? `\\"${pet}\\"` : ""}]`
	);
};

const expeditions =
	(viewer, inventory, waits = []) =>
	() => {
		const all = Array.from({ length: 26 }, (_, at) => petAt(at));
		let home = all.slice(waits.length * 3);
		let trips = waits.map((trip, at) =>
			tripOf(`test-trip-${at}`, all.slice(at * 3, at * 3 + 3), trip)
		);
		let recent = [];
		const rows = () => inventory(home.map((pet) => pet.row)).reads;
		return {
			pages: [expeditionPage],
			reads: {
				"/api/core/viewer": () => viewer,
				"/api/inventory/users/me/items": (live, query) =>
					rows()["/api/inventory/users/me/items"](live, query),
				"/api/pets": () => ({
					eggs: [],
					foods: [SANDVICH],
					page: 1,
					pages: 1,
					pets: home.map(({ own }) => own),
					titles: [],
					total: home.length,
					worn: home.find(({ own }) => own.equipped)?.own ?? null,
				}),
				[API]: () => ({ now: new Date().toISOString(), recent, trips }),
			},
			writes: [
				{
					answer: (_path, { hours, petIds, place }) => {
						const gone = home.filter(({ own }) => petIds.includes(own.id));
						home = home.filter((pet) => !gone.includes(pet));
						const trip = tripOf(`test-trip-${Date.now()}`, gone, {
							hours,
							left: hours,
							place,
						});
						trips = [...trips, trip];
						return { now: new Date().toISOString(), trip };
					},
					method: "POST",
					path: SEND,
				},
				{
					answer: ([, id, way]) => {
						const trip = trips.find((one) => one.id === id);
						trips = trips.filter((one) => one !== trip);
						home = all.filter(
							({ own }) =>
								!trips.some(({ pets }) =>
									pets.some(({ serial }) => serial === own.serial)
								)
						);
						if (way === "call-back") {
							return { id };
						}
						recent = [trip, ...recent];
						return { balance: 1_000_000 + RESULT.credits, trip };
					},
					method: "POST",
					path: END,
				},
				{
					answer: ([, id]) => {
						const pet = all.find(({ own }) => own.id === id).own;
						pet.food = 100;
						pet.hunger = "fed";
						return { favourite: true, left: 2, pet };
					},
					method: "POST",
					path: FEED,
				},
			],
		};
	};

const BACK = { hours: 8, left: 0, place: "pl_badwater" };
const AWAY = { hours: 4, left: 1.6, place: "ctf_2fort" };

/** The sets of breeding, the incubator, expeditions and My pets: one player's. */
export const petTripSets = (viewer, inventory) => ({
	...breedingSets(viewer, inventory),
	...incubatorSets(viewer),
	...myPetsSets(viewer, inventory),
	expeditions: expeditions(viewer, inventory),
	"expeditions-away": expeditions(viewer, inventory, [AWAY]),
	"expeditions-back": expeditions(viewer, inventory, [BACK, AWAY]),
});
