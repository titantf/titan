// The counts of posts and comments a reader has on screen (#1567). Read by
// the same rules as the posts themselves: a removed one, one by a player the
// reader blocked, a guild's own post they may not read and everything under
// those are left out, exactly as an id that never existed. Guestbook posts
// are left out too (the model hides them).
import {
	DELETED,
	mongoose,
	PostModel,
	WITH_GUILD_ONLY,
	WITH_REPLIES,
} from "@hype/db";

import { guildPostAccess } from "../guilds/post-access";
import { blockedIdsOf, notByBlocked } from "./block-checks";
import { isDisplayablePost } from "./post-visibility";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

export interface PostCounts {
	commentCount: number;
	id: string;
	likeCount: number;
}

interface CountedRow {
	_id: ObjectIdT;
	commentCount?: number;
	guildId?: ObjectIdT | null;
	guildOnly?: boolean | null;
	kind?: string | null;
	likeCount?: number;
	payload?: unknown;
	/** Set on a comment: the post it is under. */
	postId?: ObjectIdT | null;
	refId?: unknown;
}

const FIELDS =
	"commentCount guildId guildOnly kind likeCount payload postId refId";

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
		{ ...WITH_GUILD_ONLY, ...WITH_REPLIES }
	).lean<CountedRow[]>();
	return new Map(rows.map((row) => [String(row._id), row]));
}

/** Which of `posts` the viewer may read, asking once for each guild. */
async function readablePosts(
	posts: Iterable<CountedRow>,
	viewer: Viewer | null
): Promise<Set<string>> {
	const byGuild = new Map<string, ReturnType<typeof guildPostAccess>>();
	const readable = new Set<string>();
	await Promise.all(
		[...posts].filter(isDisplayablePost).map(async (post) => {
			const guild = post.guildOnly ? String(post.guildId) : "";
			const access = byGuild.get(guild) ?? guildPostAccess(post, viewer);
			byGuild.set(guild, access);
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
	return rows
		.filter((row) => readable.has(String(row.postId ?? row._id)))
		.map((row) => ({
			commentCount: row.commentCount ?? 0,
			id: String(row._id),
			likeCount: row.likeCount ?? 0,
		}));
}
