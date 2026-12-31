// What a page of the feed shows for its rows (#789): a repost becomes the post
// behind it, with who reposted it, and a post comes up once per page however
// many people reposted it. A repost whose post the reader may not see any more
// (removed, kept to a guild since, its author blocked, a kind they filter out)
// drops out, so it never says that there is something hidden.
import type { mongoose } from "@hype/db";
import { PostModel } from "@hype/db";
import { withFeedGuildRights } from "../guilds/posts";
import { loadAuthors, unknownAuthor } from "./authors";
import type { PostRead } from "./feed-filter";
import { POST_FIELDS, type PostLean } from "./post-fields";
import { type FeedPost, serializePosts } from "./posts";
import type { Viewer } from "./viewer";

type ObjectIdT = mongoose.Types.ObjectId;

/** A post of the feed, and the repost it is shown for, if any. */
export interface ShownRow {
	post: PostLean;
	repost?: PostLean;
}

/** The read narrowed to these posts. */
export const amongIds = ({ filter }: PostRead, ids: ObjectIdT[]) => ({
	...filter,
	// Under $and: the filter may ask something of `_id` itself.
	$and: [
		...((filter.$and as Record<string, unknown>[] | undefined) ?? []),
		{ _id: { $in: ids } },
	],
});

/** Which of these posts the reader may see behind a repost, as id strings. */
export async function readableOriginals(
	originals: PostRead,
	ids: ObjectIdT[]
): Promise<Set<string>> {
	if (ids.length === 0) {
		return new Set();
	}
	const rows = await PostModel.find(
		amongIds(originals, ids),
		"_id",
		originals.options
	).lean<{ _id: ObjectIdT }[]>();
	return new Set(rows.map((row) => String(row._id)));
}

/**
 * The rows as posts, in their order. The first row of a post keeps its place,
 * later ones are left out (the post itself too, further down the page).
 */
export async function resolveReposts(
	rows: PostLean[],
	originals: PostRead
): Promise<ShownRow[]> {
	const ids = rows.flatMap((row) => row.repostOfId ?? []);
	const posts = ids.length
		? await PostModel.find(
				amongIds(originals, ids),
				POST_FIELDS,
				originals.options
			).lean<PostLean[]>()
		: [];
	const byId = new Map(posts.map((post) => [String(post._id), post]));
	const seen = new Set<string>();
	const shown: ShownRow[] = [];
	for (const row of rows) {
		const post = row.repostOfId ? byId.get(String(row.repostOfId)) : row;
		if (post && !seen.has(String(post._id))) {
			seen.add(String(post._id));
			shown.push(row.repostOfId ? { post, repost: row } : { post });
		}
	}
	return shown;
}

/** The rows for the reader, with their guild rights and who reposted. */
export async function serializeRows(
	rows: ShownRow[],
	viewer: Viewer | null
): Promise<FeedPost[]> {
	const posts = rows.map((row) => row.post);
	const [items, reposters] = await Promise.all([
		serializePosts(posts, viewer).then((serialized) =>
			withFeedGuildRights(posts, serialized, viewer)
		),
		loadAuthors(rows.flatMap((row) => row.repost?.authorId ?? [])),
	]);
	return items.map((item, i) => {
		const repost = rows[i]?.repost;
		if (!repost?.authorId) {
			return item;
		}
		const by = String(repost.authorId);
		return {
			...item,
			repost: {
				at: repost.createdAt.toISOString(),
				by: reposters.get(by) ?? unknownAuthor(by),
				id: String(repost._id),
			},
		};
	});
}
