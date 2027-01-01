// Thread comments as the API returns them: author, rendered HTML, the
// viewer's like, the emote reactions (#1235), and the thread author's marks
// (#529: their own comments get an Author badge, comments they liked an
// "author liked" mark).
import type {
	ForumComment as CommentDto,
	ReactionGroup,
} from "@hype/contracts/forum";
import { type ForumComment, ForumCommentLikeModel } from "@hype/db";
import { asShown } from "../../lib/staff-buttons";
import {
	authorOf,
	type ForumAuthor,
	loadAuthors,
	loadPostCounts,
} from "./authors";
import { isLegacyComment, renderCommentHtml } from "./comment-html";
import { buildRenderContext, type RenderContext } from "./format";
import { type ObjectId, Types } from "./mongo";
import { replyReactions } from "./reaction-groups";
import { isAdmin, isMod, type ThreadDoc, type Viewer } from "./shared";

/** What the thread of a comment says about it. */
export type CommentThread = Pick<
	ThreadDoc,
	"allowReactions" | "archivedAt" | "authorId" | "locked"
>;

export type CommentDoc = ForumComment & { _id: ObjectId };

/**
 * The author and admins edit a comment (#908), as threads; not in an archived
 * thread, and in a locked one only admins.
 */
export function mayEditComment(
	c: Pick<CommentDoc, "authorId">,
	thread: CommentThread,
	viewer: Viewer | null
): boolean {
	if (!viewer || thread.archivedAt) {
		return false;
	}
	return (
		isAdmin(viewer) || (String(c.authorId) === viewer.id && !thread.locked)
	);
}

/** Ids of the comments among `ids` that `userId` liked. */
async function likedBy(
	ids: ObjectId[],
	userId: ObjectId | string | null
): Promise<Set<string>> {
	if (!userId) {
		return new Set();
	}
	const likes = await ForumCommentLikeModel.find({
		commentId: { $in: ids },
		userId: new Types.ObjectId(String(userId)),
	})
		.select({ commentId: 1 })
		.lean();
	return new Set(likes.map((l) => String(l.commentId)));
}

function toDto(
	c: CommentDoc,
	ctx: RenderContext,
	authors: Map<string, ForumAuthor>,
	posts: Map<string, number>,
	liked: Set<string>,
	marks: {
		liked: Set<string>;
		reactions: Map<string, ReactionGroup[]>;
		thread: CommentThread;
	},
	viewer: Viewer | null
): CommentDto {
	const byThreadAuthor = String(c.authorId) === String(marks.thread.authorId);
	const shown = asShown(viewer);
	const canEdit = mayEditComment(c, marks.thread, shown);
	return {
		author: {
			...authorOf(authors, c.authorId),
			posts: posts.get(String(c.authorId)) ?? 0,
		},
		byThreadAuthor,
		canDelete: Boolean(
			shown && (String(c.authorId) === shown.id || isMod(shown))
		),
		canEdit,
		createdAt: new Date(c.createdAt).toISOString(),
		editedAt: c.editedAt ? new Date(c.editedAt).toISOString() : null,
		html: renderCommentHtml(c, ctx),
		id: String(c._id),
		inReplyTo:
			c.inReplyToId && String(c.inReplyToId) !== String(c.parentId)
				? String(c.inReplyToId)
				: null,
		legacyId: typeof c.legacyId === "number" ? c.legacyId : null,
		liked: liked.has(String(c._id)),
		likedByThreadAuthor: !byThreadAuthor && marks.liked.has(String(c._id)),
		likes: c.likeCount ?? 0,
		...(canEdit ? { message: c.message } : {}),
		parentId: c.parentId ? String(c.parentId) : null,
		reactions: marks.reactions.get(String(c._id)) ?? [],
		replies: [],
	};
}

/** `thread`: the thread these comments are on. */
export async function hydrate(
	docs: CommentDoc[],
	viewer: Viewer | null,
	thread: CommentThread
): Promise<CommentDto[]> {
	if (docs.length === 0) {
		return [];
	}
	const ids = docs.map((d) => d._id);
	const authorIds = docs.map((d) => d.authorId);
	const [authors, posts, ctx, liked, authorLiked, reactions] =
		await Promise.all([
			loadAuthors(authorIds),
			loadPostCounts(authorIds),
			buildRenderContext(
				docs.map((d) => d.message),
				docs.filter(isLegacyComment).map((d) => d.message)
			),
			likedBy(ids, viewer?.id ?? null),
			likedBy(ids, thread.authorId),
			thread.allowReactions === false
				? new Map<string, ReactionGroup[]>()
				: replyReactions(ids, viewer?.id),
		]);
	const marks = { liked: authorLiked, reactions, thread };
	return docs.map((d) => toDto(d, ctx, authors, posts, liked, marks, viewer));
}
