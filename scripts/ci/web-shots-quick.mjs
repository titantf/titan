// Test data of the home page's Quick access card (#2049) for the Web shots
// workflow, the sets "quick" (a hungry pet and things that wait), "quick-full"
// (a full pet, things that wait) and "quick-none" (a full pet, nothing waits)
// of web-shots-fixtures.mjs. The player and the pet are made up, the page is
// the live site's: use /activity, the home page a visitor can open too.
// "refetch" first; then "Feed", "Check in" and "Water" work
// as on the server: the pet's bar, the farm and the "!" marks change with them.

import { pets } from "./web-shots-pets.mjs";

const AT = "2026-12-25T08:00:00.000Z";
const FEED = /^\/api\/pets\/[\w-]+\/feed$/;
const CHECK_IN = /^\/api\/farm\/check-in$/;
const WATER = /^\/api\/farm\/water$/;
const SEEN = /^\/api\/me\/news\/seen$/;
const CHECK_IN_DRIPS = 20;
/** The home panel's "nobody is signed in", as the server wrote it in the page. */
const VISITOR = '\\"initial\\":null,\\"signedIn\\":false';

/** The panel with what only a player who is signed in sees. */
const playersPanel = (html) =>
	html.replace(VISITOR, VISITOR.replace("false", "true"));

/** The worn pet has another skin than its species (#6996), a colour and an effect. */
const WORN = {
	colour: "F783AC",
	effect: "unusual_calmsnowfall_parent",
	size: 109,
	skin: 1,
	species: 7,
	speciesName: "Baby Seal (Turtle)",
	unusual: null,
};
const WORN_ITEM = {
	image: "art/pets/items/baby-seal-turtle.webp",
	name: WORN.speciesName,
};

const food = (key, name, fill, count) => ({
	count,
	fill,
	item: {
		id: `item-${key}`,
		image: `art/items/pet-food-${key.replace("_", "-")}.webp`,
		name,
		quality: "Common",
		type: "Pet Food",
	},
	key,
	name,
});

/** The section of the menu a mark is in, and what waits there. */
const WAITING = {
	advent: ["advent-door"],
	arcade: ["farm-check-in", "farm-water"],
	dailies: ["daily-reward"],
	offers: ["trade-offer"],
	santa: ["santa-gift"],
};

/** Two crops that need water; watering makes the first one ripe. */
const cropsOf = (watered) => [
	{
		bed: 1,
		id: "squash",
		name: "Sentry Squash",
		need: watered ? 0 : 18,
		plantedAt: AT,
		progress: watered ? 1 : 0.7,
		stage: watered ? 3 : 2,
		stageName: watered ? "Harvest" : "Fruit",
		water: watered ? 60 : 42,
		waterNeeded: 60,
	},
	{
		bed: 2,
		id: "cabbage",
		name: "Med Cabbage",
		need: watered ? 70 : 90,
		plantedAt: AT,
		progress: watered ? 0.42 : 0.25,
		stage: 1,
		stageName: "Tree",
		water: watered ? 50 : 30,
		waterNeeded: 120,
	},
];

const NO_PAY = { cents: 0, xp: 0 };

/** The set for one signed-in test player; `inventory` answers their backpack. */
export const quick =
	(viewer, inventory, { full = false, waits = true } = {}) =>
	() => {
		const set = pets(viewer, inventory)();
		const foods = [
			food("sandvich", "Sandvich", 50, 3),
			food("bread", "Bread", 20, 12),
			food("steak", "Buffalo Steak Sandvich", 75, 1),
		];
		let fed = full ? 100 : 20;
		let drips = 38;
		const done = new Set();
		const farm = () => ({
			beds: 3,
			bonusCap: 100,
			canHarvest: done.has("farm-water"),
			checkIn: {
				done: !waits || done.has("farm-check-in"),
				nextAt: "2026-12-26T00:00:00.000Z",
			},
			crop: cropsOf(done.has("farm-water"))[0],
			crops: cropsOf(done.has("farm-water")),
			dripCap: 100,
			dripSeconds: 300,
			drips,
			finds: { perDay: 3, today: 0 },
			friends: { perDay: 5, today: 0 },
			fullInSeconds: (100 - drips) * 300,
			harvests: 14,
			idle: {
				collect: NO_PAY,
				perDay: NO_PAY,
				perHour: NO_PAY,
				today: NO_PAY,
				waiting: NO_PAY,
			},
			land: null,
			nextDripInSeconds: 240,
			seeds: {
				cabbage: 1,
				corn: 0,
				peppers: 0,
				pumpkin: 0,
				squash: 2,
				wheat: 0,
			},
			serverTime: new Date().toISOString(),
			soils: [0, 0, 0],
			week: {
				capCents: 50_000,
				paidCents: 4200,
				resetsAt: "2026-12-28T00:00:00.000Z",
			},
		});
		const news = () => ({
			off: [],
			sections: Object.entries(waits ? WAITING : {}).flatMap(([id, kinds]) => {
				const todo = kinds
					.filter((kind) => !done.has(kind))
					.map((kind) => ({ id: `test-${kind}`, kind }));
				return todo.length > 0
					? [{ at: AT, claim: true, count: 0, id, ids: [], todo }]
					: [];
			}),
		});
		const withFood = (pet) => ({
			...pet,
			...WORN,
			food: fed,
			item: { ...pet.item, ...WORN_ITEM },
		});
		const myPets = () => {
			const list = set.reads["/api/pets"]();
			return {
				...list,
				foods: foods.filter(({ count }) => count > 0),
				pets: list.pets.map((pet) => (pet.equipped ? withFood(pet) : pet)),
				worn: withFood(list.worn),
			};
		};
		return {
			...set,
			pages: [...set.pages, playersPanel],
			reads: {
				...set.reads,
				"/api/farm": farm,
				"/api/inventory/chests": () => ({
					items: [],
					kinds: [],
					page: 1,
					pages: 1,
					total: 27,
				}),
				"/api/me/news": news,
				"/api/pets": myPets,
			},
			writes: [
				...set.writes,
				{
					answer: (_path, { food: key }) => {
						const meal = foods.find((one) => one.key === key);
						const favourite = key === "sandvich";
						meal.count -= 1;
						fed = Math.min(100, fed + meal.fill * (favourite ? 1.5 : 1));
						return { favourite, pet: myPets().worn };
					},
					method: "POST",
					path: FEED,
				},
				{
					answer: () => {
						done.add("farm-check-in");
						drips += CHECK_IN_DRIPS;
						return {
							drips: CHECK_IN_DRIPS,
							play: null,
							seed: "squash",
							state: farm(),
						};
					},
					method: "POST",
					path: CHECK_IN,
				},
				{
					answer: () => {
						const poured = drips;
						done.add("farm-water");
						drips = 0;
						return { play: null, poured, state: farm() };
					},
					method: "POST",
					path: WATER,
				},
				{ answer: news, method: "PUT", path: SEEN },
			],
		};
	};
