// Who may see a wishlist (#4987). The choice is `settings.wishlist`; while it
// is unset nobody but the player (and staff) sees the list, so the hearts of
// the old shop favourites never become public by themselves. The first change
// of a list writes the choice down: a list that starts now is for friends, one
// with old hearts stays private and its player is asked once.
import {
	DEFAULT_WISHLIST_AUDIENCE,
	WISHLIST_AUDIENCES,
	type WishlistAudience,
} from "@hype/contracts/wishlist";
import { mongoose, ProfileModel, StoreFavouriteModel } from "@hype/db";

import { eitherBlocked } from "../social/block-checks";
import { socialForbidden, socialNotFound } from "../social/errors";
import { areFriends } from "../social/friends";
import { canViewProfile } from "../social/profiles";
import { isModerator, type Viewer } from "../social/viewer";

type ObjectId = mongoose.Types.ObjectId;

export interface WishlistOwner {
	settings?: {
		privateInventory?: boolean;
		privateProfile?: boolean;
		wishlist?: string | null;
		wishlistAsk?: boolean | null;
	} | null;
	steamId: string;
	userId: ObjectId;
}

const OWNER_FIELDS = {
	"settings.privateInventory": 1,
	"settings.privateProfile": 1,
	"settings.wishlist": 1,
	"settings.wishlistAsk": 1,
	steamId: 1,
	userId: 1,
};

/** The stored choice, or null while there is none. */
const chosen = (value: unknown): WishlistAudience | null =>
	WISHLIST_AUDIENCES.find((one) => one === value) ?? null;

export async function loadWishlistOwner(
	who: { steamId: string } | { userId: ObjectId }
): Promise<WishlistOwner> {
	const owner = await ProfileModel.findOne(
		who,
		OWNER_FIELDS
	).lean<WishlistOwner>();
	if (!owner) {
		throw socialNotFound("This profile does not exist.");
	}
	return owner;
}

/**
 * Whether the viewer may see the list. The player and staff always may. A
 * private profile hides it from everybody else, and so does a block, either
 * way.
 */
export async function canViewWishlist(
	owner: WishlistOwner,
	viewer: Viewer | null
): Promise<boolean> {
	if (!canViewProfile(owner, viewer)) {
		return false;
	}
	if (viewer?.id === String(owner.userId) || isModerator(viewer)) {
		return true;
	}
	const audience = chosen(owner.settings?.wishlist);
	if (audience === "everyone") {
		return !(viewer && (await eitherBlocked(owner.userId, viewer.id)));
	}
	return (
		audience === "friends" &&
		viewer !== null &&
		(await areFriends(owner.userId, new mongoose.Types.ObjectId(viewer.id)))
	);
}

/** Refuse a viewer who may not see the list, with one answer for every reason. */
export async function assertCanView(
	owner: WishlistOwner,
	viewer: Viewer | null
): Promise<void> {
	if (!(await canViewWishlist(owner, viewer))) {
		throw socialForbidden("This wishlist is private.");
	}
}

/** What the player's own page says about who sees the list. */
export function ownAudience(
	owner: WishlistOwner,
	hasItems: boolean
): { ask: boolean; audience: WishlistAudience } {
	const audience = chosen(owner.settings?.wishlist);
	if (audience) {
		return { ask: Boolean(owner.settings?.wishlistAsk), audience };
	}
	return hasItems
		? { ask: true, audience: "private" }
		: { ask: false, audience: DEFAULT_WISHLIST_AUDIENCE };
}

/**
 * Write the choice down before the first change of a list. Runs before the
 * item is saved: an item that is there already is an old heart. Of two first
 * changes at the same moment one writes, the other finds the choice made.
 */
export async function settleAudience(userId: ObjectId): Promise<void> {
	const owner = await loadWishlistOwner({ userId });
	if (chosen(owner.settings?.wishlist)) {
		return;
	}
	const old = await StoreFavouriteModel.exists({ userId });
	await ProfileModel.updateOne(
		{ "settings.wishlist": null, userId },
		{
			$set: old
				? { "settings.wishlist": "private", "settings.wishlistAsk": true }
				: { "settings.wishlist": DEFAULT_WISHLIST_AUDIENCE },
		}
	);
}
