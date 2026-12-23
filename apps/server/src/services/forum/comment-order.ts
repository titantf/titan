// The orders of a thread's top-level comments, and its newest reply for "Jump
// to latest" (#1237).
import type { ForumReplySort } from "@hype/contracts/forum";
import { FORUM_DELETED, ForumCommentModel } from "@hype/db";
import type { CommentDoc } from "./comment-dto";
import type { ObjectId } from "./mongo";

interface CommentOrder {
	/** The sort field's value of a row, for the cursor. */
	cursorValue: (d: CommentDoc) => Date | number;
	direction: 1 | -1;
	field: "createdAt" | "likeCount";
	/** Set only for an index that is on every server already. */
	hint?: Record<string, 1 | -1>;
}

/**
 * The per-thread index of a comment page, pinned: the planner can pick the
 * staff console's all-threads index and walk other threads' comments.
 */
const DATE_INDEX = {
	threadId: 1,
	deleted: 1,
	parentId: 1,
	createdAt: 1,
	_id: 1,
} as const;

/**
 * Rows that tie are ordered by id, in the same direction. The likes order has
 * no hint: its index is new, a hint for one that is not built yet fails the
 * read, and no all-threads index sorts by likes.
 */
export const COMMENT_ORDER: Record<ForumReplySort, CommentOrder> = {
	newest: {
		cursorValue: (d) => d.createdAt,
		direction: -1,
		field: "createdAt",
		hint: DATE_INDEX,
	},
	oldest: {
		cursorValue: (d) => d.createdAt,
		direction: 1,
		field: "createdAt",
		hint: DATE_INDEX,
	},
	top: {
		cursorValue: (d) => d.likeCount ?? 0,
		direction: -1,
		field: "likeCount",
	},
};

/** How far back the newest reply that shows is looked for. */
const LATEST_LOOKBACK = 20;

/**
 * The newest reply at any depth that shows to the viewer: not one by a player
 * they blocked, and not one whose top-level comment is gone.
 */
export async function latestReplyId(
	threadId: ObjectId,
	shown: (d: Pick<CommentDoc, "authorId">) => boolean
): Promise<string | null> {
	const recent = await ForumCommentModel.find({
		deleted: FORUM_DELETED.none,
		threadId,
	})
		.select({ authorId: 1, parentId: 1 })
		.sort({ createdAt: -1 })
		.hint({ threadId: 1, deleted: 1, createdAt: 1 })
		.limit(LATEST_LOOKBACK)
		.lean<Pick<CommentDoc, "_id" | "authorId" | "parentId">[]>();
	const parentIds = recent.flatMap((d) => (d.parentId ? [d.parentId] : []));
	const parents = parentIds.length
		? await ForumCommentModel.find({
				_id: { $in: parentIds },
				deleted: FORUM_DELETED.none,
			})
				.select({ authorId: 1 })
				.lean<Pick<CommentDoc, "_id" | "authorId">[]>()
		: [];
	const open = new Set(parents.filter(shown).map((d) => String(d._id)));
	const latest = recent.find(
		(d) => shown(d) && (!d.parentId || open.has(String(d.parentId)))
	);
	return latest ? String(latest._id) : null;
}
