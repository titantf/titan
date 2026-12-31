// Bulk job "feed" (#4585): each chosen pet gets one meal, the food one tap on
// the site would give it, exactly as by hand (inventory/pets/care.ts). A full
// pet, or one there is no food left for, is skipped with the reason.
import { DomainError } from "@hype/contracts/errors";
import { bestPetFood, isPetFull } from "@hype/contracts/pets/care";

import { eachInOrder } from "../core/batch-action";
import { InventoryError, itemNotFound } from "../inventory/errors";
import type { Owner } from "../inventory/items";
import { type FedPet, feedPet, petFull } from "../inventory/pets/care";
import { ownPet } from "../inventory/pets/list";
import { tellGameFed } from "../inventory/pets/site";
import { petStock } from "../inventory/pets/stock";
import { nextOfList } from "./pick";
import type { BulkHandler, Session } from "./types";

async function feedOne(
	owner: Owner,
	id: string,
	session: Session
): Promise<FedPet> {
	const pet = await ownPet(owner.userId, id, session);
	if (!pet) {
		throw itemNotFound();
	}
	if (isPetFull(pet.food)) {
		throw petFull();
	}
	const { foods } = await petStock(owner.userId);
	const food = bestPetFood(pet.food, pet.favouriteFood, foods);
	if (!food) {
		throw new InventoryError(409, "NO_FOOD", "You have no pet food left.");
	}
	return await feedPet(owner, id, food.key, { session, via: "applied" });
}

export const petFeedHandler: BulkHandler = {
	// One that is refused must not hold the others back.
	groupSize: 1,
	paid: false,
	picker: () => (job, want) => Promise.resolve(nextOfList(job, want)),
	refused: (error): error is DomainError =>
		error instanceof DomainError && error.status < 500,
	async work(_job, owner, ids, session) {
		const meals = await eachInOrder(ids, (id) => feedOne(owner, id, session));
		return {
			after: async () => {
				await eachInOrder(meals, (meal) => tellGameFed(owner, meal));
			},
			gains: [],
		};
	},
};
