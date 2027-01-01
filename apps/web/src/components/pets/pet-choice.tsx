// A player's own pets as things to pick from: for a food or a title (#2060) and
// for breeding (#2017).
import {
	type OwnPet,
	PETS_PER_PAGE,
	type PetsResponse,
} from "@hype/contracts/pets/api";
import type { PetCopyView } from "@hype/contracts/pets/copy-view";
import { Empty, EmptyHeader } from "@hype/ui/components/empty";
import Link from "next/link";

import type { PickerItem } from "@/components/items/picker/item-picker";
import { formatNumberFull } from "@/lib/format";

/** The name its owner gave it, or its species. */
export const nameOf = (pet: OwnPet): string => pet.name || pet.speciesName;

/** The pet as every item card shows it: with the words of an earned title. */
export const petCopyOf = (own: OwnPet): PetCopyView => ({
	...own,
	title: own.title?.earned ? own.title.text : "",
});

export interface PetChoice extends PickerItem {
	own: OwnPet;
}

/** The pet as its tile and the picker show it. */
export const choiceOf = (own: OwnPet): PetChoice => ({
	...own.item,
	id: own.id,
	level: own.level,
	own,
	pet: petCopyOf(own),
	serial: own.serial,
	shiny: own.shiny,
	unusual: own.unusual,
});

/** Every pet that is listed, the one that is out first. */
export const petChoices = ({ pets, worn }: PetsResponse): PetChoice[] =>
	[...(worn ? [worn] : []), ...pets.filter(({ id }) => id !== worn?.id)].map(
		choiceOf
	);

/** One pet of the list, or null; the worn one is known on every page. */
export const ownPetIn = (
	{ pets, worn }: PetsResponse,
	id: string
): OwnPet | null =>
	pets.find((pet) => pet.id === id) ?? (worn?.id === id ? worn : null);

/** The first page with the pets of the later ones, each pet once. */
export function withRest(
	first: PetsResponse,
	rest: readonly PetsResponse[]
): PetsResponse {
	// A pet can move to another page between two reads.
	const pets = new Map(
		[first, ...rest].flatMap((page) => page.pets).map((own) => [own.id, own])
	);
	return { ...first, pets: [...pets.values()] };
}

/** Which pets a picker does not list, or null when it has all of them. */
export function missingPets({
	loading,
	pages,
	read,
}: {
	loading: boolean;
	/** Pages there are. */
	pages: number;
	/** Pages in the list. */
	read: number;
}): string | null {
	if (loading) {
		return "Your other pets are loading.";
	}
	return read < pages
		? `Only your ${formatNumberFull(read * PETS_PER_PAGE)} highest level pets are in this list.`
		: null;
}

/**
 * The team after a press on `id`: off when it was in, else added while there is
 * room. With room for one, the new pet takes the place of the other. `team` has
 * only pets that are still there, so one that is gone takes no place.
 */
export function togglePick(
	team: readonly { id: string }[],
	id: string,
	most: number
): string[] {
	const ids = team.map((pet) => pet.id);
	if (ids.includes(id)) {
		return ids.filter((one) => one !== id);
	}
	if (most === 1) {
		return [id];
	}
	return ids.length < most ? [...ids, id] : ids;
}

/** "2 of 3 picked", and which pets the list lacks. */
export const pickedLine = (
	picked: number,
	most: number,
	note: string | null
): string => `${picked} of ${most} picked${note ? `. ${note}` : ""}`;

/**
 * Said to a player without a pet, where one is needed. A pet that is on an
 * expedition or in a stadium is not in the bag, so it may only be away.
 */
export function NoPetYet() {
	return (
		<p className="text-muted-foreground text-sm">
			You have no pet at home. Hatch one from a{" "}
			<Link className="underline underline-offset-2" href="/shop?q=Pet+Egg">
				Pet Egg
			</Link>
			, or wait until one is back from an expedition or a stadium.
		</p>
	);
}

/** The same words in a box, where they are all a page has to show. */
export function NoPetBox() {
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<NoPetYet />
			</EmptyHeader>
		</Empty>
	);
}
