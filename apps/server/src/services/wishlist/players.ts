// Other players' wishlists (#4987): one player's list with the spare copies
// the viewer can give, and the friends who have something on theirs.
import { FOLLOW_MAX } from "@hype/contracts/follows";
import {
	type FriendWishlists,
	type PlayerWishlist,
	WISH_PREVIEW,
} from "@hype/contracts/wishlist";
import { type mongoose, ProfileModel, StoreFavouriteModel } from "@hype/db";

import { type BirthdayHolder, giftWindow } from "../birthday-gifts/window";
import { catalogItemsOf } from "../item-catalog";
import { loadAuthors } from "../social/authors";
import { blockedEitherWay } from "../social/block-checks";
import { mutualFriends } from "../social/follows";
import type { Viewer } from "../social/viewer";
import { assertCanView, loadWishlistOwner } from "./audience";
import { oid, type WishRow, wishesOf, wishRows } from "./list";
import type { OfferSettings } from "./offers";
import { friendTakes, mineFor, type Spare, spareOf, takesFrom } from "./spare";

type ObjectId = mongoose.Types.ObjectId;

/** Most friends the gift shop lists. */
const FRIENDS_MAX = 60;

/** GET /wishlist/players/:steamId: the list as the viewer may see it. */
export async function playerWishlist(
	steamId: string,
	viewer: Viewer | null
): Promise<PlayerWishlist> {
	const owner = await loadWishlistOwner({ steamId });
	await assertCanView(owner, viewer);
	const own = viewer?.id === String(owner.userId);
	const rows = await wishRows(owner.userId);
	const giver = viewer && !own && rows.length > 0 ? viewer.id : null;
	const [wishes, spare, takes] = await Promise.all([
		// The book is part of the inventory: a private one keeps its gaps.
		wishesOf(
			rows,
			own || !owner.settings?.privateInventory ? owner.userId : null
		),
		giver
			? spareOf(
					giver,
					rows.map((row) => row.itemId)
				)
			: new Map<string, Spare>(),
		giver ? takesFrom(owner.userId, giver) : { gifts: false, trades: false },
	]);
	return {
		items: wishes.map((wish) => ({
			...wish,
			mine: mineFor(spare.get(wish.item.id), takes),
		})),
		own,
		playerId: String(owner.userId),
	};
}

interface OpenFriend extends BirthdayHolder {
	settings?: (BirthdayHolder["settings"] & OfferSettings) | null;
	userId: ObjectId;
}

/** The friends whose list is open to their friends. */
async function openFriends(userId: ObjectId): Promise<OpenFriend[]> {
	const friends = (await mutualFriends(userId, FOLLOW_MAX)).map(
		(friend) => friend.userId
	);
	if (friends.length === 0) {
		return [];
	}
	const [blocked, open] = await Promise.all([
		blockedEitherWay(userId, friends),
		ProfileModel.find(
			{
				"settings.privateProfile": { $ne: true },
				"settings.wishlist": { $in: ["everyone", "friends"] },
				userId: { $in: friends },
			},
			{
				birthday: 1,
				"settings.openGifts": 1,
				"settings.privateInventory": 1,
				"settings.timezone": 1,
				"settings.tradeOffersTitan": 1,
				userId: 1,
			}
		).lean<OpenFriend[]>(),
	]);
	return open.filter((friend) => !blocked.has(String(friend.userId)));
}

/** The friends with a row on their list: birthdays, then the newest wish. */
async function wishingFriends(user: ObjectId) {
	const open = await openFriends(user);
	if (open.length === 0) {
		return [];
	}
	const latest = await StoreFavouriteModel.aggregate<{
		_id: ObjectId;
		at: Date;
	}>([
		{ $match: { userId: { $in: open.map((friend) => friend.userId) } } },
		{ $group: { _id: "$userId", at: { $max: "$createdAt" } } },
	]);
	const changed = new Map(
		latest.map((row) => [String(row._id), row.at.getTime()])
	);
	const now = new Date();
	return open
		.flatMap((friend) => {
			const at = changed.get(String(friend.userId));
			return at === undefined
				? []
				: [{ at, friend, window: giftWindow(friend, now) }];
		})
		.sort(
			(a, b) =>
				(b.window?.daysLeft ?? -1) - (a.window?.daysLeft ?? -1) || b.at - a.at
		)
		.slice(0, FRIENDS_MAX);
}

/**
 * GET /wishlist/friends: friends with something on their list. Who has a
 * birthday comes first, then who the viewer can give the most.
 */
export async function friendWishlists(user: string): Promise<FriendWishlists> {
	const wishing = await wishingFriends(oid(user));
	if (wishing.length === 0) {
		return { friends: [] };
	}
	const lists: WishRow[][] = await Promise.all(
		wishing.map(({ friend }) => wishRows(friend.userId))
	);
	const ids = [...new Set(lists.flat().map((row) => String(row.itemId)))];
	const [authors, items, spare] = await Promise.all([
		loadAuthors(wishing.map(({ friend }) => String(friend.userId))),
		catalogItemsOf(new Set(ids)),
		spareOf(user, ids.map(oid)),
	]);
	const friends = wishing.flatMap(({ friend, window }, i) => {
		const player = authors.get(String(friend.userId));
		const wished = (lists[i] ?? []).flatMap((row) => {
			const item = items.get(String(row.itemId));
			return item ? [item] : [];
		});
		if (!player || wished.length === 0) {
			return [];
		}
		const takes = friendTakes(friend.settings);
		return [
			{
				birthday: window
					? { daysLeft: window.daysLeft, today: window.today }
					: null,
				canGive: wished.filter((item) => mineFor(spare.get(item.id), takes))
					.length,
				count: wished.length,
				items: wished
					.slice(0, WISH_PREVIEW)
					.map(({ id, image, name, quality, slug, type }) => ({
						id,
						image,
						name,
						quality,
						slug,
						type,
					})),
				player: { ...player },
			},
		];
	});
	return {
		friends: friends.sort(
			(a, b) =>
				(b.birthday?.daysLeft ?? -1) - (a.birthday?.daysLeft ?? -1) ||
				b.canGive - a.canGive
		),
	};
}
