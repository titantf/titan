// Friends (#149): two players who follow each other. There is no friends
// collection; both follow rows existing is the friendship. This file answers
// questions about friends; the writes are in ./friend-requests, the lists in
// ./friend-lists.
import type { FriendsListAudience } from "@hype/contracts/friend-requests";
import { FollowModel, mongoose } from "@hype/db";

import { eitherBlocked } from "./block-checks";
import { friendsSince } from "./follows";
import { canViewProfile } from "./profiles";
import { isModerator, type Viewer } from "./viewer";

type ObjectId = mongoose.Types.ObjectId;

/**
 * Whether two players are friends right now: they follow each other and
 * neither blocked the other. The one check for features open to friends only
 * (private messages, #249). It asks no minimum age; features that need one
 * (farm watering, birthday gifts) compare `friendsSince` themselves.
 */
export async function areFriends(
	a: ObjectId,
	b: ObjectId,
	session?: mongoose.ClientSession
): Promise<boolean> {
	if (a.equals(b)) {
		return false;
	}
	// A block already deletes both follows; asking again covers a follow
	// written at the same moment as the block.
	const [since, blocked] = await Promise.all([
		friendsSince(a, b, session),
		eitherBlocked(a, b),
	]);
	return since !== null && !blocked;
}

/** How many friends a player has, of all those they follow. */
export async function friendsAmong(
	userId: ObjectId,
	following: readonly ObjectId[]
): Promise<number> {
	if (following.length === 0) {
		return 0;
	}
	return await FollowModel.countDocuments({
		followeeId: userId,
		followerId: { $in: following },
	});
}

/** The stored choice; unset and unknown values are the default. */
const audienceOf = (value: unknown): FriendsListAudience =>
	value === "friends" || value === "private" ? value : "everyone";

/**
 * Whether the viewer may see a player's friends. The same answer covers the
 * followers and following lists: who is in both of them is a friend, so
 * leaving them open would give the hidden list away. The owner and staff
 * always may; a private profile hides them from everyone else first.
 */
export async function canViewFriends(
	profile: {
		settings?: {
			friendsList?: string | null;
			privateProfile?: boolean;
		} | null;
		userId: ObjectId;
	},
	viewer: Viewer | null
): Promise<boolean> {
	if (!canViewProfile(profile, viewer)) {
		return false;
	}
	const audience = audienceOf(profile.settings?.friendsList);
	if (audience === "everyone") {
		return true;
	}
	if (!viewer) {
		return false;
	}
	if (viewer.id === String(profile.userId) || isModerator(viewer)) {
		return true;
	}
	return (
		audience === "friends" &&
		(await areFriends(profile.userId, new mongoose.Types.ObjectId(viewer.id)))
	);
}
