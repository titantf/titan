// Friend requests (#149). A request is the sender's follow with
// `friendAskedAt` on it: it asks the other player to follow back. Accepting
// is that follow back. Declining marks the row (`friendDeclinedAt`) and tells
// nobody: the sender keeps seeing "Requested". Once both follows exist the
// marks are cleared (`settleFriends`), so a friendship never carries one.
import {
	FRIEND_DECLINE_DAYS,
	FRIEND_REQUEST_NOTICE_DAYS,
	type FriendState,
	type FriendStatus,
} from "@hype/contracts/friend-requests";
import { FollowModel, type mongoose, RateLimitModel } from "@hype/db";

import { hitMongo } from "../../lib/rate-limit";
import { assertNotBlocked } from "./block-checks";
import { SocialError } from "./errors";
import {
	addFollow,
	finishFriends,
	friendsSince,
	noticeNewFollow,
	removeFollow,
	settleFriends,
	userBySteamId,
} from "./follows";
import {
	clearFriendRequestBell,
	noticeFriendAccept,
	noticeFriendRequest,
	quietly,
	reopenFriendRequestBell,
} from "./friend-notices";

type ObjectId = mongoose.Types.ObjectId;

interface Row {
	createdAt: Date;
	followerId: ObjectId;
	friendAskedAt?: Date;
	friendDeclinedAt?: Date;
	postBellAt?: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Both windows live outside the follow row, so unfollowing (which deletes the
// row) and asking again cannot reset them.
const noticeKey = (from: ObjectId, to: ObjectId) =>
	`social.friend.notice:${from}:${to}`;
const declineKey = (from: ObjectId, to: ObjectId) =>
	`social.friend.decline:${from}:${to}`;

/** Whether `to` declined a request of `from` in the last FRIEND_DECLINE_DAYS. */
const declinedLately = async (from: ObjectId, to: ObjectId) =>
	Boolean(
		await RateLimitModel.exists({
			key: declineKey(from, to),
			resetAt: { $gt: new Date() },
		})
	);

function stateOf(mine: Row | undefined, theirs: Row | undefined): FriendState {
	if (mine && theirs) {
		return "friends";
	}
	if (mine?.friendAskedAt) {
		return "sent";
	}
	return theirs?.friendAskedAt && !theirs.friendDeclinedAt
		? "received"
		: "none";
}

async function statusWith(
	viewerId: ObjectId,
	target: { steamId: string; userId: ObjectId }
): Promise<FriendStatus> {
	const rows = await FollowModel.find(
		{
			$or: [
				{ followeeId: target.userId, followerId: viewerId },
				{ followeeId: viewerId, followerId: target.userId },
			],
		},
		{
			createdAt: 1,
			followerId: 1,
			friendAskedAt: 1,
			friendDeclinedAt: 1,
			postBellAt: 1,
		}
	).lean<Row[]>();
	const mine = rows.find((r) => r.followerId.equals(viewerId));
	const theirs = rows.find((r) => r.followerId.equals(target.userId));
	const state = stateOf(mine, theirs);
	const asked = {
		friends: null,
		none: null,
		received: theirs?.friendAskedAt ?? null,
		sent: mine?.friendAskedAt ?? null,
	}[state];
	return {
		askedAt: asked?.toISOString() ?? null,
		followedBy: Boolean(theirs),
		following: Boolean(mine),
		mutualSince:
			mine && theirs
				? new Date(
						Math.max(mine.createdAt.getTime(), theirs.createdAt.getTime())
					).toISOString()
				: null,
		notifyPosts: Boolean(mine?.postBellAt),
		state,
		steamId: target.steamId,
	};
}

/** The other player of a write. Throws PLAYER_NOT_FOUND, CANNOT_FRIEND_SELF. */
async function otherPlayer(viewerId: ObjectId, steamId: string) {
	const target = await userBySteamId(steamId);
	if (target.userId.equals(viewerId)) {
		throw new SocialError(
			400,
			"CANNOT_FRIEND_SELF",
			"You can't be friends with yourself."
		);
	}
	return target;
}

export async function friendStatus(
	viewerId: ObjectId,
	steamId: string
): Promise<FriendStatus> {
	return await statusWith(viewerId, await userBySteamId(steamId));
}

/** Puts the request on the viewer's follow, adding it when needed. */
async function ask(viewerId: ObjectId, targetId: ObjectId) {
	const now = new Date();
	const hidden = await declinedLately(viewerId, targetId);
	const fields = {
		friendAskedAt: now,
		...(hidden ? { friendDeclinedAt: now } : {}),
	};
	const added = await addFollow(viewerId, targetId, fields);
	const marked = added
		? 1
		: (
				await FollowModel.updateOne(
					{
						followeeId: targetId,
						followerId: viewerId,
						friendAskedAt: { $exists: false },
					},
					{ $set: fields }
				)
			).modifiedCount;
	return { added, hidden, isNew: marked === 1 };
}

/**
 * Asks a player to be friends: follows them and asks for a follow back. When
 * they already follow the viewer, the two are friends at once. Safe to
 * repeat: an open request stays as it is. The other player gets one
 * notification per FRIEND_REQUEST_NOTICE_DAYS, however often the viewer
 * cancels, unfollows and asks again (it is only unread again), and none after
 * a recent decline.
 */
export async function requestFriend(
	viewerId: ObjectId,
	steamId: string
): Promise<FriendStatus> {
	const target = await otherPlayer(viewerId, steamId);
	await assertNotBlocked(viewerId, target.userId);
	if (await friendsSince(viewerId, target.userId)) {
		await finishFriends(viewerId, target.userId);
	} else {
		const { added, hidden, isNew } = await ask(viewerId, target.userId);
		const link = await settleFriends(viewerId, target.userId);
		if (link === "accepted") {
			await quietly(noticeFriendAccept(viewerId, target.userId));
		} else if (link === "friends" && added) {
			await quietly(noticeNewFollow(viewerId, target.userId));
		} else if (link === "none" && isNew && !hidden) {
			const window = await hitMongo(
				noticeKey(viewerId, target.userId),
				FRIEND_REQUEST_NOTICE_DAYS * DAY_MS
			);
			const tell =
				window.count === 1 ? noticeFriendRequest : reopenFriendRequestBell;
			await quietly(tell(viewerId, target.userId));
		}
	}
	return await statusWith(viewerId, target);
}

/**
 * Takes the viewer's own request back. They keep following the player, whose
 * notification of it is read: there is nothing left to answer.
 */
export async function cancelFriendRequest(
	viewerId: ObjectId,
	steamId: string
): Promise<FriendStatus> {
	const target = await otherPlayer(viewerId, steamId);
	await FollowModel.updateOne(
		{ followeeId: target.userId, followerId: viewerId },
		{ $unset: { friendAskedAt: 1, friendDeclinedAt: 1 } }
	);
	await quietly(clearFriendRequestBell(viewerId, target.userId));
	return await statusWith(viewerId, target);
}

/** Accepts a player's request by following them back. Safe to repeat. */
export async function acceptFriend(
	viewerId: ObjectId,
	steamId: string
): Promise<FriendStatus> {
	const target = await otherPlayer(viewerId, steamId);
	await assertNotBlocked(viewerId, target.userId);
	if (await friendsSince(viewerId, target.userId)) {
		await finishFriends(viewerId, target.userId);
	} else {
		const asked = await FollowModel.exists({
			followeeId: viewerId,
			followerId: target.userId,
			friendAskedAt: { $exists: true },
		});
		if (!asked) {
			throw new SocialError(
				409,
				"NO_FRIEND_REQUEST",
				"This friend request is no longer open."
			);
		}
		await addFollow(viewerId, target.userId);
		await finishFriends(viewerId, target.userId);
	}
	return await statusWith(viewerId, target);
}

/**
 * Declines a player's request. They are not told, keep following the viewer,
 * and a new request from them stays hidden for FRIEND_DECLINE_DAYS.
 */
export async function declineFriend(
	viewerId: ObjectId,
	steamId: string
): Promise<FriendStatus> {
	const target = await otherPlayer(viewerId, steamId);
	const declined = await FollowModel.updateOne(
		{
			followeeId: viewerId,
			followerId: target.userId,
			friendAskedAt: { $exists: true },
			friendDeclinedAt: { $exists: false },
		},
		{ $set: { friendDeclinedAt: new Date() } }
	);
	if (declined.modifiedCount === 1) {
		await hitMongo(
			declineKey(target.userId, viewerId),
			FRIEND_DECLINE_DAYS * DAY_MS
		);
		await quietly(clearFriendRequestBell(target.userId, viewerId));
	}
	return await statusWith(viewerId, target);
}

/**
 * Ends a friendship: the viewer stops following the player, who keeps
 * following the viewer and is not told. Does nothing when they are not
 * friends, so a late or repeated call never removes a plain follow.
 */
export async function removeFriend(
	viewerId: ObjectId,
	steamId: string
): Promise<FriendStatus> {
	const target = await otherPlayer(viewerId, steamId);
	if (await friendsSince(viewerId, target.userId)) {
		await removeFollow(viewerId, target.userId);
	}
	return await statusWith(viewerId, target);
}
