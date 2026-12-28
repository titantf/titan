/**
 * What the share card of a player's MvM Book shows (#4074): the missions they
 * finished, the ones with 5 stars and their chests.
 */
import type { InventoryOwner } from "@hype/contracts/inventory";
import type { MissionBook } from "@hype/contracts/mission-book";

import type { DetailCardModel } from "./detail-card";
import {
	isOpenOwner,
	type OwnerReads,
	ownerName,
	PRIVACY_REVALIDATE,
	readOwner,
} from "./inventory-model";
import { cardRead } from "./read";
import { formatCount } from "./text";

const STEAMID64 = /^\d{17}$/;

/**
 * The book follows the profile's privacy, not the inventory's. It was read
 * signed out, which the API refuses for a private profile.
 */
export const bookOwner = ({ owner }: MissionBook): InventoryOwner => ({
	...owner,
	maxSlots: 0,
	privateInventory: false,
	privateProfile: false,
});

/** A player's MvM Book; null when they may not be named outside the site. */
export function missionBookCard(
	book: MissionBook,
	reads: OwnerReads
): DetailCardModel | null {
	const owner = bookOwner(book);
	if (!isOpenOwner(owner, reads)) {
		return null;
	}
	const name = ownerName(owner);
	const avatar = owner.avatar || null;
	const { fiveStars, mapChests, missions, starChests } = book.totals;
	const line = `${formatCount(missions.done)} of ${formatCount(missions.of)} missions finished`;
	return {
		alt: `${name}'s MvM Book on titan.tf: ${line}`,
		art: { kind: "avatar", src: avatar },
		facts: [
			{ label: "5 stars", value: formatCount(fiveStars.done) },
			{ label: "Star chests", value: formatCount(starChests.done) },
			{ label: "Map chests", value: formatCount(mapChests.done) },
		],
		kind: "Collection",
		person: { avatar, name },
		text: `${line}.`,
		title: "MvM Book",
	};
}

/** The book as a signed-out visitor sees it; null when they may not. */
export async function readMissionBook(
	steamId: string | undefined
): Promise<MissionBook | null> {
	return steamId && STEAMID64.test(steamId)
		? await cardRead<MissionBook>(
				`/api/social/profiles/${steamId}/missions/book`,
				PRIVACY_REVALIDATE
			)
		: null;
}

/** `/u/<steamId>/collection/mvm`. */
export async function loadMissionBook(
	steamId: string | undefined
): Promise<DetailCardModel | null> {
	const book = await readMissionBook(steamId);
	return book ? missionBookCard(book, await readOwner(bookOwner(book))) : null;
}
