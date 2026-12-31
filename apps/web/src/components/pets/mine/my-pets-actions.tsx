// What can be done with several pets at once (#4585), and why not. In one place
// so the bar and its tests agree.
import type { OwnPet, PetFoodStock } from "@hype/contracts/pets/api";
import { isPetFull } from "@hype/contracts/pets/care";
import {
	HeartIcon,
	HeartOffIcon,
	MapIcon,
	TagIcon,
	UtensilsIcon,
} from "lucide-react";

import type { BulkAction } from "@/components/admin/bulk/bulk-bar";

import { sellable, tripRefusal } from "./mine-list";

export type SeveralAct = "favourite" | "feed" | "sell" | "trip";

/** Why none of these pets can be fed, or null. */
function feedRefusal(
	picked: readonly OwnPet[],
	foods: readonly PetFoodStock[]
): string | null {
	if (picked.every(({ food }) => isPetFull(food))) {
		return "They are full.";
	}
	return foods.some(({ count }) => count > 0) ? null : "You have no pet food.";
}

/** Every pet has its heart already: then the button takes them off. */
export const allFavourites = (picked: readonly OwnPet[]): boolean =>
	picked.every(({ favourite }) => favourite);

export function severalActions(
	picked: readonly OwnPet[],
	foods: readonly PetFoodStock[]
): BulkAction<SeveralAct>[] {
	const noFeed = feedRefusal(picked, foods);
	const noTrip = tripRefusal(picked.length);
	const { kept, pets } = sellable(picked);
	const hearts = allFavourites(picked);
	return [
		{
			disabled: noFeed !== null,
			hint: noFeed ?? "One meal each, of the food that suits it best.",
			icon: <UtensilsIcon />,
			id: "feed",
			label: "Feed one meal",
		},
		{
			icon: hearts ? <HeartOffIcon /> : <HeartIcon />,
			id: "favourite",
			label: hearts ? "Take out of favourites" : "Make favourites",
		},
		{
			disabled: noTrip !== null,
			hint: noTrip ?? undefined,
			icon: <MapIcon />,
			id: "trip",
			label: "Send on an expedition",
		},
		{
			disabled: pets.length === 0,
			hint: kept ?? undefined,
			icon: <TagIcon />,
			id: "sell",
			label: "Sell",
		},
	];
}
