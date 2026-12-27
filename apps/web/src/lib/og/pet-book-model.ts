/**
 * What the share card of a player's pet book shows (#2592): how much of it is
 * filled in, and some of the species in it.
 */
import type { PetBookResponse } from "@hype/contracts/pets/api";
import { petPicture } from "@hype/contracts/pets/picture";

import type { DetailCardModel } from "./detail-card";
import { GRID_MAX } from "./detail-layout";
import {
	isOpenOwner,
	type OwnerReads,
	ownerName,
	PRIVACY_REVALIDATE,
	readOwner,
	userKey,
} from "./inventory-model";
import { cardRead } from "./read";
import { formatCount } from "./text";

/** A player's pet book; null when their items may not be named outside the site. */
export function petBookCard(
	{ colours, owner, species, unusual }: PetBookResponse,
	reads: OwnerReads
): DetailCardModel | null {
	if (!isOpenOwner(owner, reads)) {
		return null;
	}
	const name = ownerName(owner);
	const avatar = owner.avatar || null;
	const found = species.filter((entry) => entry.found);
	// The pets they have now come before the ones they once had.
	const shown = [...found].sort((a, b) => b.now - a.now).slice(0, GRID_MAX);
	const line = `${formatCount(found.length)} of ${formatCount(species.length)} species`;
	return {
		alt: `${name}'s pet book on titan.tf: ${line} found`,
		art:
			shown.length === 0
				? { kind: "avatar", src: avatar }
				: {
						items: shown.map((entry) => ({ src: petPicture(entry) })),
						kind: "items",
					},
		facts: [
			{ label: "Species", value: formatCount(found.length) },
			{
				label: "Colours",
				value: formatCount(colours.filter((entry) => entry.found).length),
			},
			{
				label: "Unusual effects",
				value: formatCount(unusual.found.length),
			},
		],
		kind: "Collection",
		person: { avatar, name },
		text: `${line} found.`,
		title: "Pet Book",
	};
}

/** `/collection/<user>/pets`. */
export async function loadPetBook(
	segment: string | undefined
): Promise<DetailCardModel | null> {
	const key = userKey(segment);
	const book = key
		? await cardRead<PetBookResponse>(
				`/api/pets/book/${key}`,
				PRIVACY_REVALIDATE
			)
		: null;
	return book ? petBookCard(book, await readOwner(book.owner)) : null;
}
