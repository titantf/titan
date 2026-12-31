/**
 * What the share card of a player's wishlist shows (#4987). The API gives a
 * signed-out reader only a list that is for everyone, of a profile that is not
 * private. A banned player's list stays out of cards like their inventory.
 */
import type { PlayerWishlist } from "@hype/contracts/wishlist";

import type { ProfileRead } from "@/lib/seo-schema-social";

import type { DetailCardModel } from "./detail-card";
import {
	isOpenOwner,
	type OwnerReads,
	ownerName,
	PRIVACY_REVALIDATE,
	readOwner,
	tileOf,
	userKey,
} from "./inventory-model";
import { cardRead } from "./read";
import { clampText, countOf, formatCount } from "./text";

/** The first item large and three beside it. */
const PICTURED = 4;
const NAMED = 3;
/** Longest item name a line of the card carries. */
const NAME_MAX = 60;

/** The player and their list from the top; null when it has no card. */
export function wishlistCard(
	{ isPrivate, user }: Pick<ProfileRead, "isPrivate" | "user">,
	{ items }: Pick<PlayerWishlist, "items">,
	reads: OwnerReads
): DetailCardModel | null {
	const open = isOpenOwner(
		{ privateInventory: false, privateProfile: isPrivate },
		reads
	);
	if (!open || items.length === 0) {
		return null;
	}
	const name = ownerName(user);
	const names = items
		.slice(0, NAMED)
		.map(({ item }) => clampText(item.name, NAME_MAX).trim())
		.filter(Boolean);
	const more = items.length - names.length;
	const line = [...names, ...(more > 0 ? [`${formatCount(more)} more`] : [])];
	return {
		alt: `${name}'s wishlist on titan.tf: ${countOf(items.length, "item")}, first ${names.join(", ")}`,
		art: {
			items: items.slice(0, PICTURED).map(({ item }) => tileOf(item)),
			kind: "items",
			lead: true,
		},
		facts: [
			{
				label: items.length === 1 ? "Item" : "Items",
				value: formatCount(items.length),
			},
		],
		kind: "Wishlist",
		person: { avatar: user.avatar || null, name },
		text: line.join(", "),
		title: "Wishlist",
	};
}

/** `/u/<user>/wishlist`. */
export async function loadWishlist(
	segment: string | undefined
): Promise<DetailCardModel | null> {
	const key = userKey(segment);
	const profile = key
		? await cardRead<ProfileRead>(
				`/api/social/profiles/${key}`,
				PRIVACY_REVALIDATE
			)
		: null;
	// Most lists are not for everyone: the API would only refuse them (#5490).
	if (!profile || profile.isPrivate || profile.wishlistOpen === false) {
		return null;
	}
	const { steamId } = profile.user;
	const [list, reads] = await Promise.all([
		cardRead<PlayerWishlist>(
			`/api/commerce/wishlist/players/${encodeURIComponent(steamId)}`,
			PRIVACY_REVALIDATE
		),
		readOwner({ steamId }),
	]);
	return list ? wishlistCard(profile, list, reads) : null;
}
