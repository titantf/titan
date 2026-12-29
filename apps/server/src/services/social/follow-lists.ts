// Follower and following counts and lists of a profile (like X). Counts are
// public; the lists and the number of friends follow the profile's privacy and
// the owner's "who can see my friends" choice (`canViewFriends`). Each row says whether that player
// follows the viewer ("Follows you") and whether the viewer follows them.

import {
	FOLLOW_MAX,
	type FollowCounts,
	type FollowListKind,
	type FollowListPage,
} from "@hype/contracts/follows";
import { FollowModel, mongoose, ProfileModel } from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import { type AuthorSummary, loadAuthors } from "./authors";
import { SocialError, socialForbidden } from "./errors";
import { followeeIds } from "./follows";
import { canViewFriends, friendsAmong } from "./friends";
import { rememberLarge } from "./large-counts";
import { canViewProfile, loadProfileDoc } from "./profiles";
import type { Viewer } from "./viewer";

type ObjectId = mongoose.Types.ObjectId;

interface FollowRow {
	_id: ObjectId;
	createdAt: Date;
	followeeId: ObjectId;
	followerId: ObjectId;
}

const followerCount = rememberLarge((userId) =>
	FollowModel.countDocuments({
		followeeId: new mongoose.Types.ObjectId(userId),
	})
);

/** How many players they follow, and how many of those follow them back. */
async function followingOf(
	profile: Parameters<typeof canViewFriends>[0],
	viewer: Viewer | null
): Promise<{ following: number; friends: number | null }> {
	const { userId } = profile;
	const count = () => FollowModel.countDocuments({ followerId: userId });
	if (!(await canViewFriends(profile, viewer))) {
		return { following: await count(), friends: null };
	}
	// Friends are looked up among the players they follow, so that one list
	// answers both, unless it is as long as it can be.
	const ids = await followeeIds(userId);
	const [following, friends] = await Promise.all([
		ids.length < FOLLOW_MAX ? ids.length : count(),
		friendsAmong(userId, ids),
	]);
	return { following, friends };
}

/** The two counts are public; `friends` is null when the viewer may not see it. */
export async function followCounts(
	steamId: string,
	viewer: Viewer | null
): Promise<FollowCounts> {
	const profile = await ProfileModel.findOne(
		{ steamId },
		{
			"settings.friendsList": 1,
			"settings.privateProfile": 1,
			steamId: 1,
			userId: 1,
		}
	).lean();
	if (!profile?.userId) {
		throw new SocialError(
			404,
			"PLAYER_NOT_FOUND",
			"No player with that Steam ID."
		);
	}
	const { userId } = profile;
	const [followers, { following, friends }] = await Promise.all([
		followerCount(String(userId)),
		followingOf(profile, viewer),
	]);
	return { followers, following, friends, steamId: profile.steamId };
}

/** Which of `ids` the viewer follows, and which follow the viewer. */
export async function viewerLinks(
	viewer: Viewer | null,
	ids: ObjectId[]
): Promise<{ followsYou: Set<string>; following: Set<string> }> {
	if (!viewer || ids.length === 0) {
		return { followsYou: new Set(), following: new Set() };
	}
	const me = new mongoose.Types.ObjectId(viewer.id);
	const [mine, theirs] = await Promise.all([
		FollowModel.find(
			{ followeeId: { $in: ids }, followerId: me },
			{ followeeId: 1 }
		).lean<{ followeeId: ObjectId }[]>(),
		FollowModel.find(
			{ followeeId: me, followerId: { $in: ids } },
			{ followerId: 1 }
		).lean<{ followerId: ObjectId }[]>(),
	]);
	return {
		followsYou: new Set(theirs.map((r) => String(r.followerId))),
		following: new Set(mine.map((r) => String(r.followeeId))),
	};
}

/**
 * One page of a profile's Followers (`kind: "followers"`) or Following list,
 * newest follow first. Throws FORBIDDEN for a private profile, or when its
 * owner does not show the viewer their friends.
 */
export async function listFollows(
	steamId: string,
	kind: FollowListKind,
	page: { cursor?: string; limit: number },
	viewer: Viewer | null
): Promise<FollowListPage<AuthorSummary>> {
	const profile = await loadProfileDoc(steamId);
	if (!canViewProfile(profile, viewer)) {
		throw socialForbidden("This profile is private.");
	}
	if (!(await canViewFriends(profile, viewer))) {
		throw socialForbidden(
			"This player keeps their friends and follows private."
		);
	}
	const side = kind === "followers" ? "followeeId" : "followerId";
	const docs = await FollowModel.find({
		[side]: profile.userId,
		...cursorFilter(page.cursor, "createdAt", -1),
	})
		.sort({ createdAt: -1, _id: -1 })
		.limit(page.limit + 1)
		.lean<FollowRow[]>();
	const rows = cursorPage(docs, page.limit, (d) => ({
		id: d._id,
		v: d.createdAt,
	}));
	const other = (row: FollowRow) =>
		kind === "followers" ? row.followerId : row.followeeId;
	const ids = rows.items.map(other);
	const [cards, links] = await Promise.all([
		loadAuthors(ids),
		viewerLinks(viewer, ids),
	]);
	const items = rows.items.flatMap((row) => {
		const id = String(other(row));
		const player = cards.get(id);
		// A deleted account keeps no profile: leave its row out.
		return player
			? [
					{
						followsYou: links.followsYou.has(id),
						following: links.following.has(id),
						player,
						since: createdIsoOf(row),
					},
				]
			: [];
	});
	return { items, nextCursor: rows.nextCursor };
}

/**
 * The authors of the viewer's Following feed: everyone they follow, and the
 * viewer (your own posts show there too, as on X).
 */
export async function followingFeedAuthors(
	viewer: Viewer
): Promise<ObjectId[]> {
	const me = new mongoose.Types.ObjectId(viewer.id);
	return [me, ...(await followeeIds(me))];
}
