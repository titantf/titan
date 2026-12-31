// The two places of a pair and the list each one opens (#2890).
import { PET_PARTNERS_LISTED } from "@hype/contracts/pets/breeding-api";

export type Place = "first" | "partner";

/** The inventory id of the pet in each place; null while it is empty. */
export type PairIds = Record<Place, string | null>;

/** The place whose pet says which others can join it. */
export const leadPlaceOf = (ids: PairIds): Place =>
	ids.first || !ids.partner ? "first" : "partner";

/**
 * Does this place choose from all pets, or from those that fit the other? While
 * nobody is picked there is no pet to fit, so either place shows them all.
 */
export function choosesFromAll(ids: PairIds, place: Place): boolean {
	const lead = leadPlaceOf(ids);
	return place === lead || ids[lead] === null;
}

/** What to say under a list that is not all the pets the player has, or null. */
export function listNote({
	fromAll,
	pages,
	partners,
}: {
	fromAll: boolean;
	/** Pages of the list of all pets; the window has the first. */
	pages: number;
	/** How many pets the server listed that could join the one that leads. */
	partners: number | null;
}): string | null {
	if (fromAll) {
		return pages > 1
			? "These are your highest level pets. For another one, open that pet and press Breed."
			: null;
	}
	return partners !== null && partners >= PET_PARTNERS_LISTED
		? `This list ends at ${PET_PARTNERS_LISTED} pets, those that can breed now first. For another one, open that pet and press Breed.`
		: null;
}
