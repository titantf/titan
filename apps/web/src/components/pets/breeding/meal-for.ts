import type { OwnPet, PetFoodStock } from "@hype/contracts/pets/api";
import { PET_FED_ABOVE, petMealFill } from "@hype/contracts/pets/care";

/**
 * The food that makes a hungry pet ready to breed with the least of it: the
 * smallest meal that is enough, or else the biggest there is.
 */
export function mealFor(
	foods: readonly PetFoodStock[],
	own: Pick<OwnPet, "favouriteFood" | "food">
): PetFoodStock | null {
	const fillOf = ({ fill, key }: PetFoodStock) =>
		petMealFill(fill, key === own.favouriteFood);
	const meals = foods
		.filter(({ count }) => count > 0)
		.toSorted((a, b) => fillOf(a) - fillOf(b));
	return (
		meals.find((meal) => own.food + fillOf(meal) > PET_FED_ABOVE) ??
		meals.at(-1) ??
		null
	);
}
