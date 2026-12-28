// Comment likes (legacy like_forum_comment.php) and the shared live-comment
// lookup, split from comments.ts.
import {
	FORUM_DELETED,
	type ForumComment,
	ForumCommentLikeModel,
	ForumCommentModel,
	NotificationModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { blockersAmong } from "../social/block-checks";
import { assertNotArchived } from "./archive";
import { authorOf, loadAuthors } from "./authors";
import { commentNotFound, isDuplicateKey } from "./errors";
import { type ObjectId, Types } from "./mongo";
import { notifyForum, quote } from "./notify";
import { findThread, idFilter, type Viewer } from "./shared";

type CommentDoc = ForumComment & { _id: ObjectId };

/** One "liked your comment" notification per liker and comment per day. */
export const COMMENT_LIKE_NOTIFY_WINDOW_MS = 86_400_000;

/** A comment that is not deleted, or COMMENT_NOT_FOUND. */
export async function findComment(id: string): Promise<CommentDoc> {
	const filter = idFilter(id);
	const comment = filter
		? await ForumCommentModel.findOne({
				...filter,
				deleted: FORUM_DELETED.none,
			}).lean<CommentDoc>()
		: null;
	if (!comment) {
		throw commentNotFound();
	}
	return comment;
}

/** Nobody sees a reply that is deleted, or whose top-level comment is. */
export async function isShown(comment: CommentDoc): Promise<boolean> {
	return (
		comment.deleted === FORUM_DELETED.none &&
		(!comment.parentId ||
			(await ForumCommentModel.exists({
				_id: comment.parentId,
				deleted: FORUM_DELETED.none,
			})) !== null)
	);
}

/**
 * Toggle a like (legacy 'liked' | 'disliked'), or set an explicit state when
 * `desired` is given (PUT — safe to retry). The author is notified at most
 * once per (liker, comment), so like/unlike toggling cannot spam. A comment
 * nobody sees takes no likes (#4477).
 */
export async function toggleCommentLike(
	viewer: Viewer,
	id: string,
	desired?: boolean
): Promise<{ liked: boolean; likes: number }> {
	const comment = await findComment(id);
	if (!(await isShown(comment))) {
		throw commentNotFound();
	}
	assertNotArchived(await findThread(String(comment.threadId)));
	const userId = new Types.ObjectId(viewer.id);
	const key = { commentId: comment._id, userId };
	const liked = await withTransaction(async (session) => {
		if (desired === true) {
			if (await ForumCommentLikeModel.exists(key).session(session)) {
				return true;
			}
		} else {
			const removed = await ForumCommentLikeModel.deleteOne(key, { session });
			if (removed.deletedCount > 0) {
				await ForumCommentModel.updateOne(
					{ _id: comment._id, likeCount: { $gt: 0 } },
					{ $inc: { likeCount: -1 } },
					{ session }
				);
				return false;
			}
			if (desired === false) {
				return false;
			}
		}
		await ForumCommentLikeModel.create([key], { session });
		await ForumCommentModel.updateOne(
			{ _id: comment._id },
			{ $inc: { likeCount: 1 } },
			{ session }
		);
		if (String(comment.authorId) !== viewer.id) {
			// Bounded like social likes: the {recipientId, createdAt} range
			// reads only the author's recent notifications, not all of them.
			const already = await NotificationModel.exists({
				createdAt: {
					$gte: new Date(Date.now() - COMMENT_LIKE_NOTIFY_WINDOW_MS),
				},
				"payload.commentId": String(comment._id),
				recipientId: comment.authorId,
				senderId: userId,
				type: "forum.comment.like",
			}).session(session);
			const blockers = await blockersAmong(userId, [comment.authorId]);
			if (!already && blockers.size === 0) {
				const me = authorOf(await loadAuthors([userId]), userId);
				await notifyForum(
					[
						{
							commentId: comment._id,
							message: `${me.name} liked your forum comment: "${quote(comment.message)}"`,
							recipientId: comment.authorId,
							senderId: userId,
							threadId: comment.threadId,
							title: "New Like",
							type: "forum.comment.like",
						},
					],
					session
				);
			}
		}
		return true;
	}).catch((error: unknown) => {
		if (isDuplicateKey(error)) {
			return true;
		}
		throw error;
	});
	const fresh = await ForumCommentModel.findById(comment._id)
		.select({ likeCount: 1 })
		.lean();
	return { liked, likes: fresh?.likeCount ?? 0 };
}
