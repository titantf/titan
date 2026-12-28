"use client";

import type { OwnPet, PetFoodStock } from "@hype/contracts/pets/api";
import { petPower } from "@hype/contracts/pets/battle";
import {
	EXPEDITION_MAX_PETS,
	EXPEDITION_MOOD_BONUS,
	type ExpeditionPlace,
} from "@hype/contracts/pets/expeditions";
import { PET_MOOD_NAMES } from "@hype/contracts/pets/words";
import { Button } from "@hype/ui/components/button";
import { PawPrintIcon } from "lucide-react";
import Link from "next/link";

import { ItemTile } from "@/components/items/item-tile";

import { mealFor } from "../breeding/meal-for";
import { useFeedPet } from "../pet-api";
import { choiceOf, nameOf } from "../pet-choice";

/** Gives a pet that lacks food for the trip a meal, right where it says so. */
function Meal({
	foods,
	need,
	own,
}: {
	foods: readonly PetFoodStock[];
	need: number;
	own: OwnPet;
}) {
	const feed = useFeedPet(own.id);
	const meal = mealFor(foods, own);
	const look = "h-auto min-h-8 w-full whitespace-normal px-1.5 py-1";
	return (
		<>
			<p className="font-medium text-destructive text-xs">
				Has {own.food}% food, needs {need}%
			</p>
			{meal ? (
				<Button
					busy={feed.isPending}
					className={look}
					onClick={() => feed.mutate({ food: meal.key })}
					size="sm"
					variant="outline"
				>
					Feed {meal.name}
				</Button>
			) : (
				<Button
					className={look}
					nativeButton={false}
					render={<Link href="/shop?category=Pet+Food" />}
					size="sm"
					variant="outline"
				>
					Get pet food
				</Button>
			)}
		</>
	);
}

/** The pets that go: a tap on any place opens the list. */
export function TeamSlots({
	foods,
	need,
	onPick,
	place,
	team,
}: {
	foods: readonly PetFoodStock[];
	/** Food each pet needs for the trip. */
	need: number;
	onPick: () => void;
	place: ExpeditionPlace;
	team: readonly OwnPet[];
}) {
	return (
		<div className="space-y-2">
			<p className="font-semibold">Pets</p>
			<ul className="grid max-w-lg grid-cols-3 gap-2 sm:gap-4">
				{Array.from({ length: EXPEDITION_MAX_PETS }, (_, at) => {
					const own = team[at];
					return (
						<li
							className="min-w-0 space-y-1 text-center"
							key={own?.id ?? `free-${at}`}
						>
							<button
								className="aspect-square w-full rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
								onClick={onPick}
								type="button"
							>
								{own ? (
									<>
										<ItemTile
											beside="name"
											className="rounded-xl"
											item={choiceOf(own)}
											size="fill"
											sizes="(min-width: 640px) 10rem, 30vw"
											tooltip={false}
										/>
										<span className="sr-only">Change {nameOf(own)}</span>
									</>
								) : (
									<span className="flex size-full flex-col items-center justify-center gap-1.5 rounded-xl bg-tint p-1 font-medium text-sm leading-tight hover:bg-tint-strong">
										<PawPrintIcon aria-hidden="true" className="size-6" />
										Pick a pet
									</span>
								)}
							</button>
							{own ? (
								<>
									<p className="break-words font-semibold text-sm leading-tight">
										{nameOf(own)}
									</p>
									<p className="text-muted-foreground text-xs">
										Strength {petPower(own.stats)}
										<br />
										{PET_MOOD_NAMES[own.mood]}
										{place.moods.includes(own.mood)
											? `, +${EXPEDITION_MOOD_BONUS}%`
											: ""}
									</p>
									{own.food < need ? (
										<Meal foods={foods} need={need} own={own} />
									) : null}
								</>
							) : null}
						</li>
					);
				})}
			</ul>
			<p className="text-muted-foreground text-xs">
				Each pet eats {need}% food on this trip. Stronger pets have a better
				chance.
			</p>
		</div>
	);
}
