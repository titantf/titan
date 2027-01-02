// Test data of breeding (#2017) for the Web shots workflow: a made-up player
// with 26 pets, among them a hungry one, one that rests and a baby.
// - "breeding": /pets/breeding with both places free, "Breed" gives an
//   egg; /pets/breeding?pet=<id of FIRST> starts with that pet, and
//   /inventory/me has the pets, each with its own window,
// - "breeding-egg": the egg of two of them waits, two days to go,
// - "breeding-ready": it can hatch, and "Hatch" brings the young.
// Writes are answered here and never reach titan.tf.

import { itemOf, LOOK, row, SANDVICH } from "./web-shots-pets.mjs";
import { signedInPage } from "./web-shots-signed-in.mjs";

const PAGE = "/pets/breeding";
const DAY_MS = 86_400_000;
const BREED = /^\/api\/pets\/breeding$/;
const HATCH = /^\/api\/pets\/breeding\/[\w-]+\/hatch$/;
const FEED = /^\/api\/pets\/([\w-]+)\/feed$/;
const PRICE = 35_000;
/** The id of the pet at this place, as real ones look. */
const idOf = (at) => `6b17c15cc0fdef37b62c${String(at).padStart(4, "0")}`;
/** The words after the page's own address in the card's props. */
const CALLBACK =
	/(\\"callbackURL\\":\\")\/pets\/breeding(?:\?pet=([0-9a-f]{24}))?\\"/;

const SPECIES = [
	["Seal", "seal", 1],
	["Balloonicorn", "balloonicorn", 42],
	["Yeti", "yeti", 60],
	["Frog", "frog", 61],
	["Owl", "owl", 62],
	["Pebbles The Penguin", "pebbles-the-penguin", 63],
	["Doggy Dog", "doggy-dog", 64],
	["Macaw", "macaw", 65],
];
const RARITIES = ["Legendary", "Epic", "Rare", "Uncommon", "Common"];
const NAMES = ["Sir Sparkles", "Waddles", "", "Pancake", "", "Captain Biscuit"];

/** What is special about a few of them. */
const special = (soon) => ({
	3: { food: 30, hunger: "hungry" },
	4: { litters: 1, restsUntil: soon },
	5: { grownAt: soon },
	6: { food: 40, hunger: "hungry" },
});

export function petAt(at) {
	const [speciesName, slug, species] = SPECIES[at % SPECIES.length];
	const rarity = RARITIES[Math.min(Math.floor(at / 4), 4)];
	const pet = {
		...LOOK,
		gender: at % 2 === 0 ? "female" : "male",
		level: Math.max(1, 10 - Math.floor(at / 3)),
		name: NAMES[at] ?? "",
		perks: [{ key: "xp", tenths: 20 }],
		rarity,
		species,
		speciesName,
	};
	const unusual = at === 0 ? { id: 13, name: "Burning Flames" } : null;
	const item = row(idOf(at), 900_300 + at, {
		description: "A pet that follows you in game.",
		image: `art/pets/items/${slug}.webp`,
		name: speciesName,
		pet: { ...pet, title: "" },
		quality: rarity,
		type: "Pet",
		unusual,
	});
	return {
		own: {
			...pet,
			born: new Date(Date.now() - 30 * DAY_MS).toISOString(),
			earnedTitles: [],
			equipped: at === 0,
			favourite: false,
			favouriteFood: "sandvich",
			food: 90,
			grownAt: null,
			id: idOf(at),
			item: itemOf(item),
			litters: 0,
			nextLevelXp: 600,
			perksNow: pet.perks,
			restsUntil: null,
			serial: item.serial,
			title: null,
			unusual,
			xp: 120,
			...special(new Date(Date.now() + 2 * DAY_MS).toISOString())[at],
		},
		row: item,
	};
}

const familyOf = ({
	colour,
	effect,
	gender,
	generation,
	name,
	rarity,
	serial,
	size,
	skin,
	species,
	speciesName,
	unusual,
}) => ({
	colour,
	effect,
	gender,
	generation,
	name,
	rarity,
	serial,
	size,
	skin,
	species,
	speciesName,
	unusual,
});

/** Why a pet can't breed, as the server says it. */
function reasonOf({ food, grownAt, restsUntil }) {
	if (grownAt) {
		return "BABY";
	}
	if (restsUntil) {
		return "RESTING";
	}
	return food > 50 ? null : "NOT_FED";
}

/** The odds of these two, like GET /api/pets/breeding/odds. */
function oddsOf(a, b) {
	const kinds = new Map([a, b].map((pet) => [pet.species, pet.speciesName]));
	return {
		hours: 72,
		mutationPct: 2,
		price: PRICE,
		rarities: [
			{ chancePct: 21.5, rarity: "Common" },
			{ chancePct: 24, rarity: "Uncommon" },
			{ chancePct: 26.4, rarity: "Rare" },
			{ chancePct: 17.6, rarity: "Epic" },
			{ chancePct: 10, rarity: "Legendary" },
			{ chancePct: 0.5, rarity: "Mythic" },
		],
		restDays: [4, 4],
		species: [...kinds].map(([id, name]) => ({
			chancePct: 100 / kinds.size,
			id,
			name,
		})),
		unusualPct: a.unusual || b.unusual ? 5 : 1,
	};
}

/** Puts the breeding part, with the pet of the address, on the page. */
const breedingPage = async (html) => {
	const pet = CALLBACK.exec(html)?.[2];
	const page = await signedInPage(
		PAGE,
		"BreedingView"
	)(html.replace(CALLBACK, `$1${PAGE}\\"`));
	return page.replace(
		CALLBACK,
		`$1${PAGE}\\",\\"petId\\":${pet ? `\\"${pet}\\"` : "null"}`
	);
};

const breeding =
	(viewer, inventory, waits = null) =>
	() => {
		const pets = Array.from({ length: 26 }, (_, at) => petAt(at));
		const find = (id) => pets.find(({ own }) => own.id === id)?.own;
		const eggOf = (a, b, days) => ({
			id: "test-bred-egg",
			paidAt: new Date(Date.now() - (3 - days) * DAY_MS).toISOString(),
			parents: [familyOf(a), familyOf(b)],
			price: PRICE,
			readyAt: new Date(Date.now() + days * DAY_MS).toISOString(),
		});
		let egg = waits === null ? null : eggOf(pets[0].own, pets[1].own, waits);
		const rows = () => inventory(pets.map((pet) => pet.row)).reads;
		const itemPaths = pets.map(({ own }) => `/api/inventory/items/${own.id}`);
		const partnersOf = (pet) => ({
			partners: pets
				.map(({ own }) => ({ pet: own, reason: reasonOf(own) }))
				.filter((one) => one.pet.gender !== pet.gender),
			pet,
			reason: reasonOf(pet),
		});
		return {
			pages: [breedingPage],
			reads: {
				...Object.fromEntries(
					[...itemPaths, "/api/inventory/users/me/items"].map((path) => [
						path,
						(live, query) => rows()[path](live, query),
					])
				),
				...Object.fromEntries(
					pets.map(({ own }) => [
						`/api/pets/${own.id}/partners`,
						() => partnersOf(own),
					])
				),
				"/api/core/viewer": () => viewer,
				"/api/pets": () => ({
					eggs: [],
					foods: [SANDVICH],
					page: 1,
					pages: 1,
					pets: pets.map(({ own }) => own),
					titles: [],
					total: pets.length,
					worn: pets[0].own,
				}),
				"/api/pets/breeding": () => ({ egg, now: new Date().toISOString() }),
				"/api/pets/breeding/odds": (_live, query) =>
					oddsOf(find(query.get("a")), find(query.get("b"))),
			},
			writes: [
				{
					answer: (_path, { petIds }) => {
						egg = eggOf(find(petIds[0]), find(petIds[1]), 3);
						return { balance: 1_000_000, egg };
					},
					method: "POST",
					path: BREED,
				},
				{
					answer: () => {
						egg = null;
						return { pet: petAt(8).own };
					},
					method: "POST",
					path: HATCH,
				},
				{
					answer: ([, id]) => {
						const pet = find(id);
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

export const breedingSets = (viewer, inventory) => ({
	breeding: breeding(viewer, inventory),
	"breeding-egg": breeding(viewer, inventory, 2),
	"breeding-ready": breeding(viewer, inventory, 0),
});
