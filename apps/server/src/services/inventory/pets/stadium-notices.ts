// What the owners of the pets in a stadium are told (#3613).
import { petSpecies } from "@hype/contracts/pets/species";
import type { mongoose } from "@hype/db";
import { formatCredits } from "@hype/db/lib/wallet";

import { notify } from "../../core/notifications";
import type { ClientSession } from "../items";
import { mapTitle } from "./stadium-maps";

interface Told {
	name?: string;
	species: number;
	userId: mongoose.Types.ObjectId;
}

/** The name of a pet for a line of text: its own, or its species. */
export const petName = ({
	name,
	species,
}: Pick<Told, "name" | "species">): string =>
	name || (petSpecies(species)?.name ?? "Pet");

/** Each owner of these pets is told `message` of their own. */
async function tellOwners(
	pets: readonly Told[],
	map: string,
	what: { title: string; type: string },
	message: (pet: string, place: string) => string,
	session: ClientSession
): Promise<void> {
	if (pets.length === 0) {
		return;
	}
	const place = await mapTitle(map);
	for (const pet of pets) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
		await notify(
			{
				category: "items",
				href: `/pets/stadiums/${map}`,
				message: message(petName(pet), place),
				recipientId: pet.userId,
				...what,
			},
			session
		);
	}
}

/** These pets went home by themselves: hungry, or after the longest stay. */
export const tellHome = (
	pets: readonly Told[],
	map: string,
	session: ClientSession
): Promise<void> =>
	tellOwners(
		pets,
		map,
		{ title: "Your pet is home", type: "pets.stadiumHome" },
		(pet, place) =>
			`${pet} came home from the stadium on ${place}: it was hungry or stayed as long as it can.`,
		session
	);

/** These pets lost their place to `by`. */
export const tellBeaten = (
	pets: readonly Told[],
	map: string,
	by: string,
	session: ClientSession
): Promise<void> =>
	tellOwners(
		pets,
		map,
		{ title: "Your stadium was taken", type: "pets.stadiumLost" },
		(pet, place) =>
			`${pet} lost the stadium on ${place} to ${by} and is home again.`,
		session
	);

/** What the pets of a player earned on `day` is on their balance. */
export const tellPaid = (
	userId: mongoose.Types.ObjectId,
	cents: number,
	session: ClientSession
): Promise<unknown> =>
	notify(
		{
			category: "items",
			href: "/pets/stadiums",
			message: `Your pets earned $${formatCredits(cents)} in stadiums yesterday.`,
			recipientId: userId,
			title: "Pay from your stadiums",
			type: "pets.stadiumPay",
		},
		session
	);
