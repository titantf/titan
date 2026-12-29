// The heart on several pets at once (#4585). Setting it again changes nothing,
// so a repeated request is harmless.
import type {
	FavouritePetsRequest,
	FavouritePetsResponse,
} from "@hype/contracts/pets/mine";

import { type Owner, setFavouriteForCopies } from "../items";
import { livePets } from "./worn";

export async function favouritePets(
	owner: Owner,
	{ favourite, ids }: FavouritePetsRequest
): Promise<FavouritePetsResponse> {
	const updated = await setFavouriteForCopies(
		owner,
		livePets({ _id: { $in: ids } }),
		favourite
	);
	return { favourite, updated };
}
