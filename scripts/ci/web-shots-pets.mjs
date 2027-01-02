// Test data of the Unusual pets and Pet Titles (#1949) for the Web shots
// workflow, the set "pets" of web-shots-fixtures.mjs: a made-up player with a
// Pet Egg that hatches Unusual, a level 10 Unusual pet with the titles it
// earned, a plain pet and three pet titles. "refetch" first, then on
// - /inventory/me: the egg, "See odds and hatch", "Hatch"; a pet, "Put on",
//   "Give a title", "Take title off",
// - /loadout: the pet that is worn,
// - /trading and /trading/history: two Unusual pets in a trade.
// The odds are the live ones. Writes are answered here and never reach titan.tf.

import { signedInPage } from "./web-shots-signed-in.mjs";
import { tradeOffer } from "./web-shots-trade.mjs";

const AT = "2026-12-25T02:00:00.000Z";
const PRESETS = [0, 1, 2, 3, 4, 5, 6, 7];
const HATCH = /^\/api\/pets\/hatch$/;
const SLOT = /^\/api\/inventory\/loadout\/\d\/84$/;
const TITLE = /^\/api\/pets\/([\w-]+)\/title$/;

/** An inventory row; `itemId` is the made-up catalog item. */
export const row = (id, serial, item) => ({
	count: 1,
	description: "",
	favourite: false,
	function: "",
	gift: null,
	id,
	itemId: `item-${id}`,
	legacyId: null,
	level: null,
	levelRange: null,
	limited: false,
	price: 0,
	sale: 0,
	serial,
	unusual: null,
	...item,
});

export const LOOK = {
	colour: "",
	effect: "",
	generation: 1,
	hunger: "fed",
	mood: "playful",
	name: "",
	parents: [],
	size: 100,
	skin: 0,
	stats: { attack: 62, defence: 55, health: 71 },
	title: "",
};
const PETS = {
	"pet-hatched": {
		...LOOK,
		level: 1,
		perks: [{ key: "xp", tenths: 20 }],
		rarity: "Rare",
		species: 43,
		speciesName: "Reinballoonicorn",
		unusual: { id: 17, name: "Sunbeams" },
	},
	"pet-old": {
		...LOOK,
		level: 10,
		mood: "brave",
		name: "Sir Sparkles",
		perks: [
			{ key: "xp", tenths: 45 },
			{ key: "luck", tenths: 30 },
		],
		rarity: "Legendary",
		species: 42,
		speciesName: "Balloonicorn",
		unusual: { id: 13, name: "Burning Flames" },
	},
	"pet-plain": {
		...LOOK,
		level: 3,
		perks: [{ key: "credits", tenths: 18 }],
		rarity: "Common",
		species: 1,
		speciesName: "Seal",
		unusual: null,
	},
};
const SERIALS = {
	"pet-hatched": 900_203,
	"pet-old": 900_201,
	"pet-plain": 900_202,
};
/** What the level 10 pet earned (@hype/contracts/pets/earned-titles). */
const EARNED = {
	"hours-100": { colour: "4BDEFF", text: "Friends Since Respawn" },
	"level-10": { colour: "FFD700", text: "Top Of The Class" },
};
const TITLES = {
	"title-epic": {
		colour: "B574E0",
		quality: "Epic",
		text: "Balloonicorn's Cousin",
		unusual: { id: 13, name: "Burning Flames" },
	},
	"title-medic": {
		colour: "FF8FB1",
		quality: "Common",
		text: "Pocket Medic",
		unusual: null,
	},
	"title-sandvich": {
		colour: "D9822B",
		quality: "Common",
		text: "Fed On Sandviches",
		unusual: null,
	},
};
const EGG = row("test-egg", 900_200, {
	description: "Hatch it to get a random pet.",
	image: "art/items/pet-egg.webp",
	name: "Pet Egg",
	quality: "Rare",
	type: "Pet Egg",
});

/** A pet title on this pet, or the title it earned and wears. */
function titleOf(state, id) {
	const key = state.earned.get(id);
	if (key) {
		return { ...EARNED[key], earned: key, id: null, unusual: null };
	}
	for (const [titleId, pet] of state.onPet) {
		if (pet === id) {
			const { colour, text, unusual } = TITLES[titleId];
			return { colour, earned: null, id: titleId, text, unusual };
		}
	}
	return null;
}

function petRow(state, id) {
	const { unusual, ...pet } = PETS[id];
	const earned = state.earned.get(id);
	return row(id, SERIALS[id], {
		description: "A pet that follows you in game.",
		image: `art/pets/items/${pet.speciesName.toLowerCase()}.webp`,
		name: pet.speciesName,
		pet: { ...pet, title: earned ? EARNED[earned].text : "" },
		quality: pet.rarity,
		type: "Pet",
		unusual,
	});
}

const titleRow = (id, index) => {
	const { colour, quality, text, unusual } = TITLES[id];
	return row(id, 900_210 + index, {
		description: `Shows "${text}" over your pet in game.`,
		function: colour,
		image: "images/items/name_tag.png",
		name: `Pet Title: ${text}`,
		quality,
		type: "Pet Title",
		unusual,
	});
};

/** The item of a row as the pets and a trade name it: `id` is the item's. */
export const itemOf = ({ count, favourite, id, itemId, ...item }) => ({
	...item,
	id: itemId,
});

/** The pet as GET /api/pets has it for its owner. */
const ownPet = (state, id) => {
	const { perks, ...pet } = PETS[id];
	const top = pet.level === 10;
	return {
		...pet,
		born: AT,
		earnedTitles: top ? Object.keys(EARNED) : [],
		equipped: state.worn === id,
		favourite: false,
		favouriteFood: "sandvich",
		food: 80,
		id,
		item: itemOf(petRow(state, id)),
		nextLevelXp: top ? null : 600,
		perks,
		perksNow: perks,
		serial: SERIALS[id],
		title: titleOf(state, id),
		xp: top ? 6400 : 120,
	};
};

export const SANDVICH = {
	count: 3,
	fill: 50,
	item: {
		id: "item-sandvich",
		image: "art/items/pet-food-sandvich.webp",
		name: "Sandvich",
		quality: "Common",
		type: "Pet Food",
	},
	key: "sandvich",
	name: "Sandvich",
};

/** The set for one signed-in test player; `inventory` answers their backpack. */
export const pets = (viewer, inventory) => () => {
	const state = {
		earned: new Map(),
		hatched: false,
		/** Pet title -> the pet it is on. */
		onPet: new Map([["title-sandvich", "pet-plain"]]),
		worn: "pet-old",
	};
	const mine = () =>
		state.hatched
			? ["pet-hatched", "pet-old", "pet-plain"]
			: ["pet-old", "pet-plain"];
	const owned = () => [
		...(state.hatched ? [] : [EGG]),
		...mine().map((id) => petRow(state, id)),
		...Object.keys(TITLES).map(titleRow),
	];
	const itemPaths = [EGG.id, ...Object.keys(PETS), ...Object.keys(TITLES)].map(
		(id) => `/api/inventory/items/${id}`
	);
	const ask = (path) => (live, query) =>
		inventory(owned()).reads[path]?.(live, query) ?? live;
	const slot = () => ({
		category: "Pet",
		favourite: false,
		group: "Cosmetics",
		item: state.worn ? petRow(state, state.worn) : null,
		label: "Pet",
		poolSize: null,
		random: false,
		rolled: null,
		slot: 84,
	});
	const entryOf = (id) => ({
		favourite: false,
		inventoryItemId: id,
		item: itemOf(petRow(state, id)),
	});
	const trade = tradeOffer(() => ({
		mine: [entryOf("pet-old")],
		theirs: [entryOf("pet-hatched")],
	}));
	const list = () => ({
		eggs: state.hatched ? [] : [{ count: 1, id: EGG.id, item: itemOf(EGG) }],
		foods: [SANDVICH],
		look: null,
		page: 1,
		pages: 1,
		pets: mine().map((id) => ownPet(state, id)),
		titles: Object.entries(TITLES).map(([id, look], index) => ({
			colour: look.colour,
			id,
			item: itemOf(titleRow(id, index)),
			onPet: state.onPet.get(id) ?? null,
			text: look.text,
			unusual: look.unusual,
		})),
		total: mine().length,
		worn: state.worn ? ownPet(state, state.worn) : null,
	});
	return {
		pages: [signedInPage("/loadout", "LoadoutManager"), ...trade.pages],
		reads: {
			...trade.reads,
			...Object.fromEntries(itemPaths.map((path) => [path, ask(path)])),
			"/api/core/viewer": () => viewer,
			"/api/inventory/loadout": () => ({
				activePreset: 0,
				presets: PRESETS.map((preset) => ({ preset, slots: [slot()] })),
			}),
			"/api/inventory/loadout/options": () => ({
				items: mine().map((id) => petRow(state, id)),
			}),
			"/api/inventory/loadout/weapons": () => ({
				copies: [],
				presets: PRESETS.map((preset) => ({ picks: [], preset })),
			}),
			"/api/inventory/users/me/items": ask("/api/inventory/users/me/items"),
			"/api/market/inventory": () => ({ items: mine().map(entryOf) }),
			"/api/pets": list,
		},
		writes: [
			...trade.writes,
			{
				answer: () => {
					state.hatched = true;
					return { eggId: EGG.id, pet: ownPet(state, "pet-hatched") };
				},
				method: "POST",
				path: HATCH,
			},
			{
				answer: ([, id], { earned, id: titleId }) => {
					state.earned.delete(id);
					for (const [title, pet] of state.onPet) {
						if (pet === id) {
							state.onPet.delete(title);
						}
					}
					if (earned) {
						state.earned.set(id, earned);
					} else if (titleId) {
						state.onPet.set(titleId, id);
					}
					return { pet: ownPet(state, id) };
				},
				method: "PUT",
				path: TITLE,
			},
			{
				answer: (_path, { inventoryId }) => {
					state.worn = inventoryId;
					return { slot: { ...slot(), movedFrom: null } };
				},
				method: "PUT",
				path: SLOT,
			},
			{
				answer: () => {
					state.worn = null;
					return { slot: slot() };
				},
				method: "DELETE",
				path: SLOT,
			},
		],
	};
};
