// A meal given on the website (#1608) that the game must hear about. `pet.food`
// moves every minute, so its rev watch leaves it out (services/game/items): the
// loadout is told only when the worn pet's hunger, and with it its perks, is
// another one now.
import type { FeedPetResponse } from "@hype/contracts/pets/api";
import type { PetFoodKey } from "@hype/contracts/pets/care";

import { logEvent } from "../../../lib/request-log";
import { bumpRevs, revFromDate } from "../../game/core/revs";
import type { Id, Owner } from "../items";
import { type FedPet, feedPet } from "./care";

/**
 * Tells the game of a saved meal. It never throws: the food is eaten, and a
 * game that hears it late must not fail the request.
 */
export async function tellGameFed(
	owner: Owner,
	{ hunger, pet }: Pick<FedPet, "hunger" | "pet">
): Promise<void> {
	if (pet.equipped && hunger.before !== hunger.after) {
		await bumpRevs(owner.steamId, ["loadout"], revFromDate(new Date())).catch(
			(error: unknown) => {
				logEvent("warn", { action: "pets.feed.rev" }, error);
			}
		);
	}
}

export async function feedOnSite(
	owner: Owner,
	petId: Id,
	food: PetFoodKey
): Promise<FeedPetResponse> {
	const meal = await feedPet(owner, petId, food, { via: "applied" });
	await tellGameFed(owner, meal);
	const { favourite, left, pet } = meal;
	return { favourite, left, pet };
}
