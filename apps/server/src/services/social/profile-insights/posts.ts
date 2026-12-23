// GET /insights/posts (#924): the player's own posts or replies with their
// numbers, latest or most viewed first, and the search over them.
import type {
	InsightPost,
	InsightPosts,
	InsightPostsQuery,
} from "@hype/contracts/profile-insights";
import {
	DELETED,
	mongoose,
	PostInsightModel,
	PostModel,
	ReplyModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
	WITH_REPLIES,
} from "@hype/db";
import type { LegacyTextDoc } from "@hype/db/lib/legacy-content";
import { escapeRegex } from "@hype/db/lib/text";

import { contentPreview, loadContentRenderContext } from "../content-text";
import type { Viewer } from "../viewer";
import { insightSubject } from "./subject";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

const PAGE = 20;
/** Characters of a post in the list (two lines). */
const TEXT_LENGTH = 140;
const FIELDS =
	"authorId commentCount createdAt legacyCommentId legacyId legacyTextFixedAt legacyWallId likeCount message postId";
/** A player's own posts, wherever they wrote them. */
const WITH_ALL = { ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK };

interface OwnPost extends LegacyTextDoc {
	_id: ObjectIdT;
	authorId: ObjectIdT;
	commentCount?: number;
	createdAt: Date;
	likeCount?: number;
	postId?: ObjectIdT | null;
}

type Counts = Map<string, number>;

/** Rows of one kind per post: views or shares. */
async function insightCounts(
	authorId: ObjectIdT,
	kind: "share" | "view",
	postIds?: ObjectIdT[]
): Promise<Counts> {
	const rows = await PostInsightModel.aggregate<{ _id: ObjectIdT; n: number }>([
		{
			$match: {
				authorId,
				kind,
				...(postIds ? { postId: { $in: postIds } } : {}),
			},
		},
		{ $group: { _id: "$postId", n: { $sum: 1 } } },
	]);
	return new Map(rows.map((row) => [String(row._id), row.n]));
}

/** Reposts or quotes of these posts by others. */
async function repeats(
	field: "quotedPostId" | "repostOfId",
	authorId: ObjectIdT,
	postIds: ObjectIdT[]
): Promise<Counts> {
	const rows = await PostModel.aggregate<{ _id: ObjectIdT; n: number }>([
		{
			$match: {
				authorId: { $ne: authorId },
				deleted: DELETED.visible,
				[field]: { $in: postIds },
			},
		},
		{ $group: { _id: `$${field}`, n: { $sum: 1 } } },
	]);
	return new Map(rows.map((row) => [String(row._id), row.n]));
}

async function withNumbers(
	authorId: ObjectIdT,
	posts: OwnPost[]
): Promise<InsightPost[]> {
	const ids = posts.map((p) => p._id);
	const [views, shares, reposts, quotes, context] = await Promise.all([
		insightCounts(authorId, "view", ids),
		insightCounts(authorId, "share", ids),
		repeats("repostOfId", authorId, ids),
		repeats("quotedPostId", authorId, ids),
		loadContentRenderContext(posts),
	]);
	return posts.map((post) => {
		const id = String(post._id);
		return {
			comments: post.commentCount ?? 0,
			createdAt: post.createdAt.toISOString(),
			id,
			kind: post.postId ? "replies" : "posts",
			likes: post.likeCount ?? 0,
			quotes: quotes.get(id) ?? 0,
			reposts: reposts.get(id) ?? 0,
			shares: shares.get(id) ?? 0,
			text: contentPreview(post, TEXT_LENGTH, context),
			views: views.get(id) ?? 0,
		};
	});
}

/** The page's post ids, most viewed first; the same number: newest first. */
async function mostViewed(
	authorId: ObjectIdT,
	all: { _id: ObjectIdT; createdAt: Date }[],
	skip: number
): Promise<ObjectIdT[]> {
	const views = await insightCounts(authorId, "view");
	const of = (post: { _id: ObjectIdT }) => views.get(String(post._id)) ?? 0;
	return all
		.sort(
			(a, b) => of(b) - of(a) || b.createdAt.getTime() - a.createdAt.getTime()
		)
		.slice(skip, skip + PAGE + 1)
		.map((post) => post._id);
}

export async function insightPosts(
	viewer: Viewer | null,
	query: InsightPostsQuery
): Promise<InsightPosts> {
	const { id: authorId } = await insightSubject(viewer, query.player);
	const own = {
		authorId,
		deleted: DELETED.visible,
		kind: "user" as const,
		// A repost has no text or numbers of its own.
		repostOfId: { $exists: false },
	};
	if (query.id) {
		const posts = await PostModel.find(
			{ ...own, _id: new ObjectId(query.id) },
			FIELDS,
			{ ...WITH_ALL, ...WITH_REPLIES }
		).lean<OwnPost[]>();
		return { items: await withNumbers(authorId, posts), nextPage: null };
	}
	const model = query.kind === "replies" ? ReplyModel : PostModel;
	const filter = {
		...own,
		...(query.q
			? { message: { $options: "i", $regex: escapeRegex(query.q) } }
			: {}),
	};
	const skip = (query.page - 1) * PAGE;
	let rows: OwnPost[];
	if (query.sort === "views") {
		const all = await model
			.find(filter, "_id createdAt", WITH_ALL)
			.lean<{ _id: ObjectIdT; createdAt: Date }[]>();
		const ids = await mostViewed(authorId, all, skip);
		const found = await model
			.find({ _id: { $in: ids } }, FIELDS, WITH_ALL)
			.lean<OwnPost[]>();
		const byId = new Map(found.map((post) => [String(post._id), post]));
		rows = ids.flatMap((id) => byId.get(String(id)) ?? []);
	} else {
		rows = await model
			.find(filter, FIELDS, WITH_ALL)
			.sort({ createdAt: -1, _id: -1 })
			.skip(skip)
			.limit(PAGE + 1)
			.lean<OwnPost[]>();
	}
	return {
		items: await withNumbers(authorId, rows.slice(0, PAGE)),
		nextPage: rows.length > PAGE ? query.page + 1 : null,
	};
}
