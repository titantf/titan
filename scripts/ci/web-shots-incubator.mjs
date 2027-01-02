// Test data of the incubator (#5430) for the Web shots workflow: the made-up
// player of breeding, on /pets/incubator.
// - "incubator": nothing started, two special eggs in the inventory,
// - "incubator-on": both are started, and two pets have an egg,
// - "incubator-ready": all three can hatch.
// Start, take back and hatch answer here and never reach titan.tf.

import { petAt } from "./web-shots-breeding.mjs";
import { signedInPage } from "./web-shots-signed-in.mjs";

const PAGE = "/pets/incubator";
const API = "/api/pets/incubator";
const HOUR_MS = 3_600_000;
const START = /^\/api\/pets\/incubator$/;
const END = /^\/api\/pets\/incubator\/([\w-]+)\/(hatch|take-back)$/;
const HATCH_BRED = /^\/api\/pets\/breeding\/[\w-]+\/hatch$/;

const inHours = (hours) => new Date(Date.now() + hours * HOUR_MS).toISOString();

const itemOfEgg = (key, name, quality) => ({
	description: "A special pet egg.",
	id: `test-${key}`,
	image: `art/items/pet-egg-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}.webp`,
	name,
	quality,
	type: "Pet Egg",
});

const EGGS = {
	contract: {
		egg: "contractRobot",
		item: itemOfEgg("contractRobot", "Robot Contract Egg", "Epic"),
	},
	incubator: {
		egg: "incubatorEpic",
		item: itemOfEgg("incubatorEpic", "Epic Incubator Egg", "Epic"),
	},
};

const contractAt = (share) => ({
	description: "Break robots and tanks in Mann vs. Machine.",
	name: "Spare Parts",
	tasks: [
		{ description: "Destroy 200 robots", goal: 200 },
		{ description: "Deal 25,000 damage to tanks", goal: 25_000 },
	].map((task, at) => ({
		...task,
		progress: Math.floor(task.goal * Math.min(1, share * (at + 1))),
	})),
});

const startedEgg = (kind, { hours, share }) => ({
	...EGGS[kind],
	contract: kind === "contract" ? contractAt(share) : null,
	id: `test-started-${kind}`,
	ready: kind === "contract" ? share >= 1 : hours <= 0,
	readyAt: kind === "contract" && share < 1 ? null : inHours(hours),
	startedAt: inHours(hours - 36),
});

const waitingEgg = (kind) => ({
	...EGGS[kind],
	count: 1,
	id: `test-waiting-${kind}`,
});

const familyOf = ({ own }) => ({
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
});

const incubator =
	(viewer, started = null) =>
	() => {
		const places = {
			contract: started && startedEgg("contract", started),
			incubator: started && startedEgg("incubator", started),
		};
		let bred = started && {
			id: "test-bred-egg",
			paidAt: inHours(started.hours - 72),
			parents: [familyOf(petAt(0)), familyOf(petAt(1))],
			price: 35_000,
			readyAt: inHours(started.hours * 2),
		};
		let waiting = started ? [] : ["incubator", "contract"].map(waitingEgg);
		return {
			pages: [signedInPage(PAGE, "IncubatorView")],
			reads: {
				"/api/core/viewer": () => viewer,
				[API]: () => ({
					bred,
					...places,
					now: new Date().toISOString(),
					waiting,
				}),
			},
			writes: [
				{
					answer: (_path, { eggId }) => {
						const kind = eggId.replace("test-waiting-", "");
						waiting = waiting.filter(({ id }) => id !== eggId);
						places[kind] = startedEgg(kind, { hours: 36, share: 0 });
						return { egg: places[kind] };
					},
					method: "POST",
					path: START,
				},
				{
					answer: ([, id, way]) => {
						const kind = id.replace("test-started-", "");
						places[kind] = null;
						if (way === "take-back") {
							waiting = [...waiting, waitingEgg(kind)];
							return { eggId: `test-waiting-${kind}` };
						}
						return {
							eggId: `test-waiting-${kind}`,
							eggImage: EGGS[kind].item.image,
							pet: petAt(8).own,
						};
					},
					method: "POST",
					path: END,
				},
				{
					answer: () => {
						bred = null;
						return { pet: petAt(9).own };
					},
					method: "POST",
					path: HATCH_BRED,
				},
			],
		};
	};

export const incubatorSets = (viewer) => ({
	incubator: incubator(viewer),
	"incubator-on": incubator(viewer, { hours: 20, share: 0.3 }),
	"incubator-ready": incubator(viewer, { hours: 0, share: 1 }),
});
