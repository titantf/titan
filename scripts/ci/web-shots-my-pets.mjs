// Test data of My pets (#4585) for the Web shots workflow: the made-up player
// of breeding, on /pets/mine.
// - "my-pets": 26 pets, three more away (a trip, a stadium, the Market) and
//   eggs of all six rarities on top,
// - "my-pets-many": 400 pets,
// - "my-pets-none": no pet and no egg.
// The hearts, "Put on" and "Take off", a meal for several and a sale of several
// work: the two jobs take a few seconds and the toast follows them. Writes are
// answered here and never reach titan.tf.

import { petAt } from "./web-shots-breeding.mjs";
import { gameSettings } from "./web-shots-game-settings.mjs";
import { EGG_KINDS } from "./web-shots-hatch.mjs";
import { SANDVICH } from "./web-shots-pets.mjs";
import { signedInPage } from "./web-shots-signed-in.mjs";

const PAGE = "/pets/mine";
const HOUR_MS = 3_600_000;
const JOB_MS = 5000;
const JOB = /^\/api\/pets\/mine\/(feed|sell)-jobs$/;
const HEART = /^\/api\/pets\/mine\/favourite$/;
const SEEN = /^\/api\/bulk-jobs\/test-my-pets\/seen$/;
const PET_SLOT = /^\/api\/inventory\/loadout\/0\/84$/;
const CALLBACK = `\\"callbackURL\\":\\"${PAGE}\\"`;
const NO_FILTERS = {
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
const PROPS = JSON.stringify(NO_FILTERS).replaceAll('"', '\\"');

const myPetsPage = async (html) =>
	(await signedInPage(PAGE, "MyPets")(html)).replace(
		CALLBACK,
		`${CALLBACK},\\"initialFilters\\":${PROPS}`
	);

const away = (at, more) => ({
	listingId: null,
	pet: { ...petAt(at).own, equipped: false },
	place: null,
	priceCents: null,
	until: null,
	...more,
});
const AWAY = () => [
	away(26, {
		place: "pl_badwater",
		until: new Date(Date.now() + 2.6 * HOUR_MS).toISOString(),
		where: "trip",
	}),
	away(27, { place: "cp_badlands", where: "stadium" }),
	away(28, { listingId: "test-listing", priceCents: 12_500, where: "sale" }),
];

/** A saved job that goes through pet by pet. */
const jobOf = ({ at, kind, seen, total }) => {
	const done = Math.min(
		total,
		Math.floor(((Date.now() - at) / JOB_MS) * total)
	);
	return {
		auto: false,
		best: null,
		createdAt: new Date(at).toISOString(),
		done,
		failed: [],
		finishedAt: done === total ? new Date(at + JOB_MS).toISOString() : null,
		id: "test-my-pets",
		kind,
		label: null,
		play: null,
		reel: false,
		retrying: false,
		seen,
		status: done === total ? "done" : "running",
		stopping: false,
		total,
	};
};

const entryOf = ({ row }) => ({
	inventoryItemId: row.id,
	item: { ...row, id: row.itemId },
	level: null,
	refusals: null,
	serial: row.serial,
	unusual: row.unusual,
});

const myPets =
	(viewer, inventory, { count = 26, eggs = EGG_KINDS, gone = AWAY } = {}) =>
	() => {
		const pets = Array.from({ length: count }, (_, at) => petAt(at));
		if (pets[1]) {
			pets[1].own.favourite = true;
		}
		let job = null;
		const settings = gameSettings(viewer)();
		const wornPet = () => pets.find(({ own }) => own.equipped);
		const slot = () => ({
			category: "Pet",
			favourite: false,
			group: "Cosmetics",
			item: wornPet()?.row ?? null,
			label: "Pet",
			poolSize: null,
			random: false,
			rolled: null,
			slot: 84,
		});
		/** Puts on this pet, or none. */
		const wear = (id) => {
			for (const { own } of pets) {
				own.equipped = own.id === id;
			}
			return { slot: { ...slot(), movedFrom: null } };
		};
		const rows = () => inventory(pets.map((pet) => pet.row)).reads;
		return {
			pages: [myPetsPage],
			reads: {
				...settings.reads,
				"/api/bulk-jobs": () => ({
					jobs: job && !job.seen ? [jobOf(job)] : [],
				}),
				"/api/bulk-jobs/test-my-pets": () => ({
					detail: null,
					job: jobOf(job),
				}),
				"/api/inventory/loadout": () => ({
					activePreset: 0,
					presets: [{ preset: 0, slots: [slot()] }],
				}),
				"/api/inventory/users/me/items": (live, query) =>
					rows()["/api/inventory/users/me/items"](live, query),
				"/api/market/inventory": () => ({ items: pets.map(entryOf) }),
				"/api/market/shelves": () => ({
					expanderItemId: null,
					expanders: [],
					total: 10,
					used: 2,
				}),
				"/api/pets": () => ({
					eggs: eggs.map((item, index) => ({
						count: index + 1,
						id: `test-egg-${index}`,
						item,
					})),
					foods: [SANDVICH],
					page: 1,
					pages: 1,
					pets: pets.map(({ own }) => own),
					titles: [],
					total: pets.length,
					worn: wornPet()?.own ?? null,
				}),
				"/api/pets/mine/away": () => ({ pets: gone() }),
			},
			writes: [
				...settings.writes,
				{
					answer: (_path, { inventoryId }) => wear(inventoryId),
					method: "PUT",
					path: PET_SLOT,
				},
				{ answer: () => wear(null), method: "DELETE", path: PET_SLOT },
				{
					answer: (_path, { favourite, ids }) => {
						for (const { own } of pets) {
							if (ids.includes(own.id)) {
								own.favourite = favourite;
							}
						}
						return { favourite, updated: ids.length };
					},
					method: "POST",
					path: HEART,
				},
				{
					answer: ([, kind], { ids, items }) => {
						const total = (ids ?? items).length;
						job = { at: Date.now(), kind, seen: false, total };
						return { job: jobOf(job), started: true };
					},
					method: "POST",
					path: JOB,
				},
				{
					answer: () => {
						job.seen = true;
						return jobOf(job);
					},
					method: "POST",
					path: SEEN,
				},
			],
		};
	};

const NOBODY = () => [];

export const myPetsSets = (viewer, inventory) => ({
	"my-pets": myPets(viewer, inventory),
	"my-pets-many": myPets(viewer, inventory, { count: 400 }),
	"my-pets-none": myPets(viewer, inventory, {
		count: 0,
		eggs: [],
		gone: NOBODY,
	}),
});
