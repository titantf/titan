// The counts of posts and comments a reader has on screen (#1567). Read by
// the same rules as the posts themselves: a removed one, one by a player the
// reader blocked, a guild's own post they may not read and everything under
// those are left out, exactly as an id that never existed. Guestbook posts
// are left out too (the model hides them). The comments of a page (#1636) are
// there for whoever may read the page.
import type { ReactionGroup } from "@hype/contracts/forum";
import {
	DELETED,
	mongoose,
	PostModel,
	WITH_GUILD_ONLY,
	WITH_PAGE_THREADS,
	WITH_REPLIES,
} from "@hype/db";

import { guildPostAccess } from "../guilds/post-access";
import { blockedIdsOf, notByBlocked } from "./block-checks";
import { isDisplayablePost } from "./post-visibility";
import { reactionsOn } from "./reactions-read";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

export interface PostCounts {
	commentCount: number;
	id: string;
	likeCount: number;
	/** What is there now (#6345); left out where reactions are off. */
	reactions?: ReactionGroup[];
}

interface CountedRow {
	_id: ObjectIdT;
	allowReactions?: boolean | null;
	commentCount?: number;
	guildId?: ObjectIdT | null;
	guildOnly?: boolean | null;
	kind?: string | null;
	likeCount?: number;
	/** Set on the row of a page's comments (#1636). */
	pageId?: string | null;
	pageType?: string | null;
	payload?: unknown;
	/** Set on a comment: the post it is under. */
	postId?: ObjectIdT | null;
	reactionCount?: number | null;
	refId?: unknown;
}

const FIELDS =
	"allowReactions commentCount guildId guildOnly kind likeCount pageId pageType payload postId reactionCount refId";

/** The rows of `ids` that are not removed and not by a player in `blocked`. */
async function rowsOf(
	ids: readonly ObjectIdT[],
	blocked: readonly ObjectIdT[]
): Promise<Map<string, CountedRow>> {
	if (ids.length === 0) {
		return new Map();
	}
	const rows = await PostModel.find(
		{
			_id: { $in: ids },
			deleted: DELETED.visible,
			...notByBlocked("authorId", blocked),
		},
		FIELDS,
		{ ...WITH_GUILD_ONLY, ...WITH_PAGE_THREADS, ...WITH_REPLIES }
	).lean<CountedRow[]>();
	return new Map(rows.map((row) => [String(row._id), row]));
}

/** The guild or page who may read a post is up to; "" for a public post. */
function placeOf(post: CountedRow): string {
	if (post.pageType) {
		return `${post.pageType}:${post.pageId}`;
	}
	return post.guildOnly ? String(post.guildId) : "";
}

/** Which of `posts` the viewer may read, asking once for each guild and page. */
async function readablePosts(
	posts: Iterable<CountedRow>,
	viewer: Viewer | null
): Promise<Set<string>> {
	const byPlace = new Map<string, ReturnType<typeof guildPostAccess>>();
	const readable = new Set<string>();
	await Promise.all(
		[...posts].filter(isDisplayablePost).map(async (post) => {
			const place = placeOf(post);
			const access = byPlace.get(place) ?? guildPostAccess(post, viewer);
			byPlace.set(place, access);
			if ((await access) !== "none") {
				readable.add(String(post._id));
			}
		})
	);
	return readable;
}

/** The counts of the posts and comments of `ids` the viewer may read. */
export async function readCounts(
	ids: readonly string[],
	viewer: Viewer | null
): Promise<PostCounts[]> {
	const wanted = [...new Set(ids)].map((id) => new ObjectId(id));
	if (wanted.length === 0) {
		return [];
	}
	const blocked = await blockedIdsOf(viewer?.id);
	const rows = [...(await rowsOf(wanted, blocked)).values()];
	// A comment is as readable as the post it is under.
	const above = await rowsOf(
		rows.flatMap((row) => (row.postId ? [row.postId] : [])),
		blocked
	);
	const posts = new Map(above);
	for (const row of rows) {
		if (!row.postId) {
			posts.set(String(row._id), row);
		}
	}
	const readable = await readablePosts(posts.values(), viewer);
	const shown = rows.filter((row) =>
		readable.has(String(row.postId ?? row._id))
	);
	// A comment follows the switch of its post.
	const withReactions = shown.filter(
		(row) => posts.get(String(row.postId ?? row._id))?.allowReactions
	);
	const on = new Set(withReactions);
	const reactions = await reactionsOn(withReactions, viewer?.id);
	return shown.map((row) => ({
		commentCount: row.commentCount ?? 0,
		id: String(row._id),
		likeCount: row.likeCount ?? 0,
		...(on.has(row) ? { reactions: reactions.get(String(row._id)) ?? [] } : {}),
	}));
}
