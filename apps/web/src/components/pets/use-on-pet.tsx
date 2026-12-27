"use client";

// A pet food or a pet title used from its own window (#2060): the pet that is
// out is offered first, and any other can be picked. One press sends one meal
// or one title; the window closes after it, for the food is used up.
import type {
	OwnPet,
	PetFoodStock,
	PetsResponse,
	PetTitleStock,
} from "@hype/contracts/pets/api";
import {
	isPetFull,
	type PetFoodKey,
	petMealFill,
} from "@hype/contracts/pets/care";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { PawPrintIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { ItemTile } from "@/components/items/item-tile";
import { ItemPickerDialog } from "@/components/items/picker/item-picker";
import { QueryError } from "@/components/site/query-state";
import { useFeedPet, useOwnPets, useSetPetTitle } from "./pet-api";
import { NoPetYet, nameOf, petChoices } from "./pet-choice";

/** What is used: a kind of food, or one copy of a pet title. */
export type PetUse = { food: PetFoodKey } | { titleId: string };

/** "Rex, Level 4, 60% full" under a pet, so two of one species differ. */
const factsOf = (pet: OwnPet): string =>
	[pet.name, `Level ${pet.level}`, `${pet.food}% full`]
		.filter(Boolean)
		.join(", ");

interface UseProps {
	/** "Pick another pet". */
	another: (busy: boolean) => ReactNode;
	onDone: () => void;
	pet: OwnPet;
}

/** The food of this window, for `pet`. */
function Feed({
	another,
	food,
	foodKey,
	onDone,
	pet,
}: UseProps & { food: PetFoodStock | undefined; foodKey: PetFoodKey }) {
	const feed = useFeedPet(pet.id);
	const sent = feed.isPending || feed.isSuccess;
	if (!food || food.count === 0) {
		return (
			<p className="text-muted-foreground text-xs">
				You have none of this food left.
			</p>
		);
	}
	const favourite = pet.favouriteFood === food.key;
	const full = isPetFull(pet.food);
	const fills = `${petMealFill(food.fill, favourite)}%${favourite ? ", its favourite" : ""}`;
	return (
		<>
			<p className="text-muted-foreground text-xs">
				{full
					? "Your pet is full."
					: `Uses 1 ${food.name}, you have ${food.count}. It fills ${fills}.`}
			</p>
			<div className="flex flex-wrap gap-2">
				<Button
					aria-label={`Feed ${food.name} to ${nameOf(pet)}`}
					busy={sent}
					disabled={full}
					onClick={() => feed.mutate({ food: foodKey }, { onSuccess: onDone })}
					size="sm"
				>
					Feed
				</Button>
				{another(sent)}
			</div>
		</>
	);
}

/** What putting the title on `pet` changes elsewhere. */
function titleNote(pet: OwnPet, title: PetTitleStock | undefined): string {
	if (title?.onPet) {
		return "This title is on another pet and moves here.";
	}
	return pet.title
		? `It takes the place of the title "${pet.title.text}".`
		: "It stands over your pet in the game.";
}

/** The pet title of this window, for `pet`. */
function PutOn({
	another,
	onDone,
	pet,
	title,
	titleId,
}: UseProps & { title: PetTitleStock | undefined; titleId: string }) {
	const change = useSetPetTitle(pet.id, onDone);
	const sent = change.isPending || change.isSuccess;
	const on = pet.title?.id === titleId;
	return (
		<>
			<p className="text-muted-foreground text-xs">
				{on ? "This title is on this pet." : titleNote(pet, title)}
			</p>
			<div className="flex flex-wrap gap-2">
				{on ? null : (
					<Button
						aria-label={`Put this title on ${nameOf(pet)}`}
						busy={sent}
						onClick={() => change.mutate({ earned: null, id: titleId })}
						size="sm"
					>
						Put on
					</Button>
				)}
				{another(sent)}
			</div>
		</>
	);
}

/** The food or the title with the pet it goes to. */
export function UseOnPetCard({
	onDone,
	pets,
	use,
}: {
	onDone: () => void;
	pets: PetsResponse;
	use: PetUse;
}) {
	const [picking, setPicking] = useState(false);
	const [pickedId, setPickedId] = useState<string | null>(null);
	const choices = petChoices(pets);
	if (choices.length === 0) {
		return <NoPetYet />;
	}
	const chosen =
		choices.find(({ id }) => id === (pickedId ?? pets.worn?.id)) ?? null;
	const pet = chosen?.own ?? null;
	const another = (busy: boolean) =>
		pet && choices.length === 1 ? null : (
			<Button
				disabled={busy}
				onClick={() => setPicking(true)}
				size="sm"
				variant="outline"
			>
				<PawPrintIcon />
				{pet ? "Pick another pet" : "Pick a pet"}
			</Button>
		);
	return (
		<div className="space-y-3 rounded-lg bg-tint p-3">
			{chosen && pet ? (
				<>
					<div className="flex items-center gap-3">
						<ItemTile item={chosen} size="sm" />
						<div className="min-w-0 flex-1">
							<p className="break-words font-semibold text-sm">{nameOf(pet)}</p>
							<p className="text-muted-foreground text-xs">
								{pet.id === pets.worn?.id ? "Out now. " : null}
								Level {pet.level}, {pet.food}% full
							</p>
						</div>
					</div>
					{"food" in use ? (
						<Feed
							another={another}
							food={pets.foods.find(({ key }) => key === use.food)}
							foodKey={use.food}
							key={pet.id}
							onDone={onDone}
							pet={pet}
						/>
					) : (
						<PutOn
							another={another}
							key={pet.id}
							onDone={onDone}
							pet={pet}
							title={pets.titles.find(({ id }) => id === use.titleId)}
							titleId={use.titleId}
						/>
					)}
				</>
			) : (
				<>
					<p className="text-muted-foreground text-sm">
						You have no pet out. Pick the pet to use this on.
					</p>
					{another(false)}
				</>
			)}
			<ItemPickerDialog
				defaultSort="given"
				footer={
					pets.pages > 1
						? "These are your highest level pets. For another one, open that pet."
						: null
				}
				items={choices}
				meta={({ own }) => factsOf(own)}
				onOpenChange={setPicking}
				onToggle={({ id }) => {
					setPickedId(id);
					setPicking(false);
				}}
				open={picking}
				picked={pet ? [pet.id] : []}
				single
				title="Pick a pet"
			/>
		</div>
	);
}

/** Use this food or pet title on one of your pets. */
export function UseOnPet({
	onDone,
	use,
}: {
	/** Closes the window. */
	onDone: () => void;
	use: PetUse;
}) {
	const pets = useOwnPets();
	if (pets.data) {
		return <UseOnPetCard onDone={onDone} pets={pets.data} use={use} />;
	}
	return pets.error ? (
		<QueryError
			error={pets.error}
			onRetry={() => pets.refetch()}
			title="Couldn't load your pets"
		/>
	) : (
		<Skeleton className="h-32 w-full" />
	);
}
