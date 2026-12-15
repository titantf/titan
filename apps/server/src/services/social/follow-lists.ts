// Follower and following counts and lists of a profile (like X). Counts are
// public; the lists follow the profile's privacy (a private profile's lists
// are for its owner and staff only). Each row says whether that player
// follows the viewer ("Follows you") and whether the viewer follows them.

import type {
	FollowCounts,
	FollowListKind,
	FollowListPage,
} from "@hype/contracts/follows";
import { FollowModel, mongoose } from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import { type AuthorSummary, loadAuthors } from "./authors";
import { socialForbidden } from "./errors";
import { followeeIds, userBySteamId } from "./follows";
import { canViewProfile, loadProfileDoc } from "./profiles";
import type { Viewer } from "./viewer";

type ObjectId = mongoose.Types.ObjectId;

interface FollowRow {
	_id: ObjectId;
	createdAt: Date;
	followeeId: ObjectId;
	followerId: ObjectId;
}

export async function followCounts(steamId: string): Promise<FollowCounts> {
	const target = await userBySteamId(steamId);
	const [followers, following] = await Promise.all([
		FollowModel.countDocuments({ followeeId: target.userId }),
		FollowModel.countDocuments({ followerId: target.userId }),
	]);
	return { followers, following, steamId: target.steamId };
}

/** Which of `ids` the viewer follows, and which follow the viewer. */
async function viewerLinks(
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
 * newest follow first. Throws FORBIDDEN for a private profile the viewer may
 * not see.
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
