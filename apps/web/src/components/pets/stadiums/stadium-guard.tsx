"use client";

// The player's own pet in a stadium (#3613): feed it, or call it back. Both work
// from anywhere, not only on the map.
import { petSpecies } from "@hype/contracts/pets/species";
import type { StadiumPet } from "@hype/contracts/pets/stadiums-api";
import { Button } from "@hype/ui/components/button";
import { HouseIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { mealFor } from "../breeding/meal-for";
import { useOwnPets } from "../pet-api";
import { useCallPetBack, useFeedDefender } from "./stadiums-api";

function Meal({ guard, map }: { guard: StadiumPet; map: string }) {
	const pets = useOwnPets();
	const feed = useFeedDefender(map);
	const favourite = petSpecies(guard.pet.species)?.favourite;
	if (!(pets.data && favourite) || guard.food >= 100) {
		return null;
	}
	const meal = mealFor(pets.data.foods, {
		favouriteFood: favourite,
		food: guard.food,
	});
	return meal ? (
		<Button
			busy={feed.isPending}
			onClick={() => feed.mutate({ food: meal.key })}
			size="sm"
		>
			Feed {meal.name}
		</Button>
	) : (
		<Button
			nativeButton={false}
			render={<Link href="/shop?category=Pet+Food" />}
			size="sm"
			variant="outline"
		>
			Get pet food
		</Button>
	);
}

export function GuardActions({
	guard,
	last,
	map,
}: {
	guard: StadiumPet;
	/** No other pet is in there: the stadium goes free without it. */
	last: boolean;
	map: string;
}) {
	const [asked, setAsked] = useState(false);
	const back = useCallPetBack(map);
	return (
		<div className="space-y-2">
			<div className="flex flex-wrap gap-2">
				<Meal guard={guard} map={map} />
				{asked ? null : (
					<Button onClick={() => setAsked(true)} size="sm" variant="outline">
						<HouseIcon />
						Call it back
					</Button>
				)}
			</div>
			{asked ? (
				<div className="space-y-2 rounded-xl bg-tint p-3 text-sm">
					<p>
						It comes home now and keeps what it earned.
						{last ? " The stadium is free then." : ""}
					</p>
					<div className="flex flex-wrap gap-2">
						<Button
							busy={back.isPending}
							onClick={() => back.mutate({})}
							size="sm"
							variant="destructive"
						>
							Call it back
						</Button>
						<Button onClick={() => setAsked(false)} size="sm" variant="outline">
							Let it stay
						</Button>
					</div>
				</div>
			) : null}
		</div>
	);
}
