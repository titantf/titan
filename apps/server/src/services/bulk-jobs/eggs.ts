// Bulk job "eggs" (#1997): every egg hatches through hatchEgg, with the odds,
// the hold and the records of a single hatching.
import type { HatchPetResponse, OwnPet } from "@hype/contracts/pets/api";
import type { PetCopyView } from "@hype/contracts/pets/copy-view";

import { eachInOrder } from "../core/batch-action";
import { InventoryError } from "../inventory/errors";
import { hatchEgg } from "../inventory/pets/hatch";
import { nextEggIds } from "../inventory/pets/stock";
import { serverOf } from "./auto-opened";
import { openingPicker } from "./pick";
import type { BulkGain, BulkHandler } from "./types";

/** Eggs that share one transaction, so one wait for the disk. */
const EGGS_PER_GROUP = 10;

/** What a tile and the hatching need of a pet; the rest is in its own window. */
const copyViewOf = (pet: OwnPet): PetCopyView => ({
	born: pet.born,
	colour: pet.colour,
	effect: pet.effect,
	gender: pet.gender,
	generation: pet.generation,
	grownAt: pet.grownAt,
	hunger: pet.hunger,
	level: pet.level,
	litters: pet.litters,
	mood: pet.mood,
	name: pet.name,
	parents: pet.parents,
	perks: pet.perks,
	rarity: pet.rarity,
	restsUntil: pet.restsUntil,
	size: pet.size,
	skin: pet.skin,
	species: pet.species,
	speciesName: pet.speciesName,
	stats: pet.stats,
	// A pet title is an item of its own: only an earned one is the pet's.
	title: pet.title?.earned ? pet.title.text : "",
});

const gainOf = ({ eggImage, pet }: HatchPetResponse): BulkGain => ({
	copyId: pet.id,
	eggImage,
	from: "Pet Egg",
	item: pet.item,
	pet: copyViewOf(pet),
	unusual: pet.unusual,
});

export const eggsHandler: BulkHandler = {
	groupSize: EGGS_PER_GROUP,
	paid: false,
	picker: ({ userId }) =>
		openingPicker((count, itemId) => nextEggIds(userId, count, itemId)),
	refused: (error): error is InventoryError => error instanceof InventoryError,
	async work(job, owner, ids, session) {
		// Everyone there reads which pet hatched by itself (./auto.ts).
		const saidOn = job.autoAt ? await serverOf(owner.steamId, session) : null;
		const results = await eachInOrder(ids, (id) =>
			hatchEgg(owner, id, undefined, session, saidOn)
		);
		return { gains: results.map(gainOf), results };
	},
};
