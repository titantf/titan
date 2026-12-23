// Post insights, the counting side (#790): views of activity posts, profile
// visits from a post and follows from a post. A reader counts once per post
// and UTC day; the author's own reads, bots and posts the reader can't read
// don't count. What the author sees is in ./post-insights.ts.

import type { ProfileViewSource } from "@hype/contracts/profile-insights";
import {
	DELETED,
	FollowModel,
	mongoose,
	type PostInsightKind,
	PostInsightModel,
	PostModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
	WITH_REPLIES,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { logEvent } from "../../lib/request-log";
import { guildPostAccess } from "../guilds/post-access";
import { userBySteamId } from "./follows";
import { isObjectIdString } from "./ids";
import { noteViewers, viewSourceOf } from "./profile-insights/record";
import { isBotAgent, type Reader, readerKey, utcDay } from "./reader";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

const HOUR_MS = 3_600_000;

export { isBotAgent, type Reader, readerKey, utcDay } from "./reader";

interface CountedPost {
	_id: ObjectIdT;
	authorId?: ObjectIdT | null;
	createdAt: Date;
	guestbookOfId?: ObjectIdT | null;
	guildId?: ObjectIdT | null;
	guildOnly?: boolean | null;
	/** Set on a reply (#1416): the feed post it is under. */
	postId?: ObjectIdT | null;
}

const COUNTED_FIELDS =
	"authorId createdAt guestbookOfId guildId guildOnly postId";

/** The feed posts the replies among `posts` are under; a removed one is out. */
async function rootsOf(posts: CountedPost[]) {
	const ids = posts.flatMap((p) => (p.postId ? [p.postId] : []));
	const roots = ids.length
		? await PostModel.find(
				{ _id: { $in: ids }, deleted: DELETED.visible },
				COUNTED_FIELDS,
				{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK }
			).lean<CountedPost[]>()
		: [];
	return new Map(roots.map((p) => [String(p._id), p]));
}

/**
 * The posts and replies of `ids` this reader may read and that aren't their
 * own. A reply is as readable as the post it is under.
 */
async function countablePosts(
	ids: readonly string[],
	viewer: Reader["viewer"]
): Promise<CountedPost[]> {
	const wanted = [...new Set(ids)].filter(isObjectIdString);
	if (wanted.length === 0) {
		return [];
	}
	const posts = await PostModel.find(
		{
			_id: { $in: wanted.map((id) => new ObjectId(id)) },
			authorId: { $exists: true },
			deleted: DELETED.visible,
		},
		COUNTED_FIELDS,
		{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK, ...WITH_REPLIES }
	).lean<CountedPost[]>();
	const roots = await rootsOf(posts);
	const own = (p: CountedPost) =>
		viewer !== null && String(p.authorId) === viewer.id;
	const readable = await Promise.all(
		posts.map(async (p) => {
			const root = p.postId ? roots.get(String(p.postId)) : p;
			return root && !own(p) && (await guildPostAccess(root, viewer)) !== "none"
				? p
				: null;
		})
	);
	return readable.filter((p): p is CountedPost => p !== null);
}

/** Authors among `authorIds` the signed-in reader follows. */
async function followedAuthors(
	viewer: Reader["viewer"],
	authorIds: ObjectIdT[]
): Promise<Set<string>> {
	if (!viewer || authorIds.length === 0) {
		return new Set();
	}
	const rows = await FollowModel.find(
		{ followeeId: { $in: authorIds }, followerId: new ObjectId(viewer.id) },
		"followeeId"
	).lean<{ followeeId: ObjectIdT }[]>();
	return new Set(rows.map((r) => String(r.followeeId)));
}

/** Writes one row per post unless the reader already has one today. */
async function writeRows(
	posts: CountedPost[],
	kind: PostInsightKind,
	reader: Reader,
	now: Date,
	source?: ProfileViewSource
): Promise<number> {
	const day = utcDay(now);
	const viewer = readerKey(reader, day);
	if (!viewer || posts.length === 0) {
		return 0;
	}
	const followed = await followedAuthors(
		reader.viewer,
		posts.map((p) => p.authorId as ObjectIdT)
	);
	const ops = posts.map((p) => ({
		updateOne: {
			filter: { day, kind, postId: p._id, viewer },
			update: {
				$setOnInsert: {
					ageH: Math.max(
						0,
						Math.floor((now.getTime() - p.createdAt.getTime()) / HOUR_MS)
					),
					authorId: p.authorId,
					createdAt: now,
					follower: followed.has(String(p.authorId)),
					...(source ? { source } : {}),
					...(reader.viewer ? { userId: new ObjectId(reader.viewer.id) } : {}),
				},
			},
			upsert: true,
		},
	}));
	try {
		const result = await PostInsightModel.bulkWrite(ops, { ordered: false });
		if (kind === "view" && result.upsertedCount > 0) {
			await noteViewers(
				posts.map((p) => p.authorId as ObjectIdT),
				followed,
				reader,
				now
			);
		}
		return result.upsertedCount;
	} catch (error) {
		// Two tabs counting the same post at once: the other one counted it.
		if (isDuplicateKeyError(error)) {
			return 0;
		}
		throw error;
	}
}

/** POST /posts/views: posts that were on the reader's screen. */
export async function recordPostViews(
	ids: readonly string[],
	reader: Reader,
	now = new Date(),
	from?: ProfileViewSource
): Promise<number> {
	if (isBotAgent(reader.agent)) {
		return 0;
	}
	return writeRows(
		await countablePosts(ids, reader.viewer),
		"view",
		reader,
		now,
		from ? viewSourceOf(reader, from) : undefined
	);
}

/** POST /posts/:id/share: the reader copied the post's link. */
export async function recordShare(
	postId: string,
	reader: Reader,
	now = new Date()
): Promise<number> {
	if (isBotAgent(reader.agent)) {
		return 0;
	}
	return writeRows(
		await countablePosts([postId], reader.viewer),
		"share",
		reader,
		now
	);
}

/** POST /posts/:id/profile-visit: the reader opened the author's profile from it. */
export async function recordProfileVisit(
	postId: string,
	reader: Reader,
	now = new Date()
): Promise<number> {
	if (isBotAgent(reader.agent)) {
		return 0;
	}
	return writeRows(
		await countablePosts([postId], reader.viewer),
		"profile",
		reader,
		now
	);
}

/**
 * A follow made from a post (`viaPostId` of PUT /follows/:steamId): counts
 * for the post when the player followed is its author and the follow is new.
 */
export async function recordFollowFromPost(
	postId: string,
	viewer: Pick<Viewer, "id" | "role">,
	followeeId: ObjectIdT,
	now = new Date()
): Promise<number> {
	const posts = (await countablePosts([postId], viewer)).filter((p) =>
		followeeId.equals(p.authorId as ObjectIdT)
	);
	// A signed-in player made the follow through the API: no agent to check.
	return writeRows(posts, "follow", { agent: "follow", ip: "", viewer }, now);
}

/**
 * The follow route's side of `recordFollowFromPost`: best effort, so the
 * follow itself never fails on the count.
 */
export async function countFollowFromPost(
	postId: string,
	viewer: Pick<Viewer, "id" | "role">,
	steamId: string
): Promise<void> {
	try {
		const { userId } = await userBySteamId(steamId);
		await recordFollowFromPost(postId, viewer, userId);
	} catch (error) {
		logEvent("warn", { action: "social.insights.follow_failed" }, error);
	}
}
