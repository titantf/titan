// Thread comments (legacy thread_comment.php, like_forum_comment.php,
// delete_forum_comment.php and the comment list of load_thread.php).
import type {
	ForumComment as CommentDto,
	CreateCommentResponse,
	ForumCommentList,
} from "@hype/contracts/forum";
import type { ForumComment } from "@hype/db";
import {
	FORUM_DELETED,
	FORUM_SCORE,
	ForumCommentLikeModel,
	ForumCommentModel,
	ForumSubscriptionModel,
	ForumThreadModel,
	NotificationModel,
} from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";
import type { StaffActor } from "../admin/logs";
import { logStaffAction } from "../admin/logs";
import type { ForumAuthor } from "./authors";
import { authorOf, loadAuthors, loadPostCounts } from "./authors";
import { renderCommentHtml } from "./comment-html";
import { commentNotFound, ForumError, isDuplicateKey } from "./errors";
import type { RenderContext } from "./format";
import {
	buildRenderContext,
	extractReplyToken,
	mentionTokens,
	resolveMentions,
} from "./format";
import type { ObjectId } from "./mongo";
import { Types } from "./mongo";
import type { ForumNotificationInput } from "./notify";
import {
	notifyForum,
	publicUrl,
	quote,
	relayToDiscord,
	threadHref,
} from "./notify";
import { forumDeleteAction, forumDeletedFields } from "./removal";
import { claimDailyForumReward } from "./rewards";
import type { Viewer } from "./shared";
import { findThread, idFilter, isMod } from "./shared";
import { ensureSubscribed } from "./threads";

export type { ForumComment as CommentDto } from "@hype/contracts/forum";
export {
	COMMENT_HTML_MAX_CHARS,
	COMMENT_HTML_MAX_ENTRIES,
	COMMENT_HTML_TTL_MS,
	clearCommentHtmlCache,
	commentHtmlCacheSize,
	renderCommentHtml,
} from "./comment-html";

type CommentDoc = ForumComment & { _id: ObjectId };

/** Max mentions notified per comment (anti-spam). */
export const MAX_MENTIONS = 10;

/** One "liked your comment" notification per liker and comment per day. */
export const COMMENT_LIKE_NOTIFY_WINDOW_MS = 86_400_000;

function toDto(
	c: CommentDoc,
	ctx: RenderContext,
	authors: Map<string, ForumAuthor>,
	posts: Map<string, number>,
	liked: Set<string>,
	viewer: Viewer | null
): CommentDto {
	return {
		author: {
			...authorOf(authors, c.authorId),
			posts: posts.get(String(c.authorId)) ?? 0,
		},
		canDelete: Boolean(
			viewer && (String(c.authorId) === viewer.id || isMod(viewer))
		),
		createdAt: new Date(c.createdAt).toISOString(),
		html: renderCommentHtml(c, ctx),
		id: String(c._id),
		legacyId: typeof c.legacyId === "number" ? c.legacyId : null,
		liked: liked.has(String(c._id)),
		likes: c.likeCount ?? 0,
		parentId: c.parentId ? String(c.parentId) : null,
		replies: [],
	};
}

async function hydrate(
	docs: CommentDoc[],
	viewer: Viewer | null
): Promise<CommentDto[]> {
	if (docs.length === 0) {
		return [];
	}
	const authorIds = docs.map((d) => d.authorId);
	const [authors, posts, ctx, likes] = await Promise.all([
		loadAuthors(authorIds),
		loadPostCounts(authorIds),
		buildRenderContext(docs.map((d) => d.message)),
		viewer
			? ForumCommentLikeModel.find({
					commentId: { $in: docs.map((d) => d._id) },
					userId: new Types.ObjectId(viewer.id),
				})
					.select({ commentId: 1 })
					.lean()
			: Promise.resolve([]),
	]);
	const liked = new Set(likes.map((l) => String(l.commentId)));
	return docs.map((d) => toDto(d, ctx, authors, posts, liked, viewer));
}

/** Top-level comments per page when the client does not ask (old clients). */
export const COMMENTS_DEFAULT_LIMIT = 100;
export const COMMENTS_MAX_LIMIT = 100;
/** Replies loaded for one page of top-level comments. */
export const COMMENTS_MAX_REPLIES = 1000;

/**
 * One page of top-level comments (date ASC, cursor) with their replies (one
 * level, date ASC). `total` counts every top-level comment of the thread.
 * Reads are bounded by the page: the old list loaded, hydrated and rendered up
 * to 2,000 comments per request and silently dropped the rest.
 */
export async function listComments(
	param: string,
	viewer: Viewer | null,
	page: { cursor?: string; limit?: number } = {}
): Promise<ForumCommentList> {
	const thread = await findThread(param);
	const limit = Math.min(
		Math.max(page.limit ?? COMMENTS_DEFAULT_LIMIT, 1),
		COMMENTS_MAX_LIMIT
	);
	const topFilter = {
		deleted: FORUM_DELETED.none,
		parentId: null,
		threadId: thread._id,
	};
	const [docs, total] = await Promise.all([
		ForumCommentModel.find({
			...topFilter,
			...cursorFilter(page.cursor, "createdAt", 1),
		})
			.sort({ createdAt: 1, _id: 1 })
			.limit(limit + 1)
			.lean<CommentDoc[]>(),
		ForumCommentModel.countDocuments(topFilter),
	]);
	const { items: top, nextCursor } = cursorPage(docs, limit, (d) => ({
		id: d._id,
		v: d.createdAt,
	}));
	const replies = top.length
		? await ForumCommentModel.find({
				deleted: FORUM_DELETED.none,
				parentId: { $in: top.map((d) => d._id) },
			})
				.sort({ createdAt: 1, _id: 1 })
				.limit(COMMENTS_MAX_REPLIES)
				.lean<CommentDoc[]>()
		: [];
	const dtos = await hydrate([...top, ...replies], viewer);
	const items = dtos.slice(0, top.length);
	const byId = new Map(items.map((d) => [d.id, d]));
	for (const reply of dtos.slice(top.length)) {
		if (reply.parentId) {
			byId.get(reply.parentId)?.replies.push(reply);
		}
	}
	return { items, nextCursor, total };
}

async function findReplyParent(
	threadId: ObjectId,
	replyTo: string
): Promise<CommentDoc> {
	const filter = idFilter(replyTo);
	const parent = filter
		? await ForumCommentModel.findOne({
				...filter,
				deleted: FORUM_DELETED.none,
				threadId,
			}).lean<CommentDoc>()
		: null;
	if (!parent) {
		throw new ForumError(
			400,
			"INVALID_REPLY",
			"The comment you reply to no longer exists."
		);
	}
	return parent;
}

/**
 * Post a comment. Legacy rules: `!reply <id>` (or `replyTo`) nests under a
 * comment (one level), +15 trending score, auto-subscribe, notifications for
 * mentions / the replied-to author / subscribers, daily comment reward (3 gems).
 * New: thread must exist, not be deleted or locked.
 */
export async function createComment(
	viewer: Viewer & { steamId: string },
	param: string,
	input: { content: string; replyTo?: string | null }
): Promise<CreateCommentResponse> {
	const parsed = extractReplyToken(input.content);
	const content = parsed.content.trim();
	const replyTo = input.replyTo ?? parsed.replyTo;
	if (!content) {
		throw new ForumError(400, "EMPTY_COMMENT", "You cannot post nothing!");
	}
	const thread = await findThread(param);
	if (thread.locked) {
		throw new ForumError(
			403,
			"THREAD_LOCKED",
			"This thread is locked. No further replies allowed."
		);
	}
	const parent = replyTo ? await findReplyParent(thread._id, replyTo) : null;
	const userId = new Types.ObjectId(viewer.id);
	const [authors, mentions] = await Promise.all([
		loadAuthors([userId]),
		resolveMentions(mentionTokens(content).slice(0, MAX_MENTIONS)),
	]);
	const me = authorOf(authors, userId);

	const { comment, reward } = await withTransaction(async (session) => {
		const now = new Date();
		const commentId = new Types.ObjectId();
		const doc: Record<string, unknown> = {
			_id: commentId,
			authorId: userId,
			createdAt: now,
			message: content,
			steamId: viewer.steamId,
			threadId: thread._id,
		};
		if (parent) {
			doc.parentId = parent.parentId ?? parent._id;
		}
		await ForumCommentModel.create([doc], { session });
		const bumped = await ForumThreadModel.updateOne(
			{ _id: thread._id, deleted: FORUM_DELETED.none, locked: false },
			{
				$inc: { commentCount: parent ? 0 : 1, score: FORUM_SCORE.comment },
				$set: { lastActivityAt: now },
			},
			{ session }
		);
		if (bumped.matchedCount !== 1) {
			throw new ForumError(
				403,
				"THREAD_LOCKED",
				"This thread is locked. No further replies allowed."
			);
		}
		await ensureSubscribed(thread._id, userId, session);

		// One notification per recipient: reply > mention > subscriber.
		const notes = new Map<string, ForumNotificationInput>();
		const base = { commentId, senderId: userId, threadId: thread._id };
		const subscribers = await ForumSubscriptionModel.find({
			threadId: thread._id,
		})
			.select({ userId: 1 })
			.limit(5000)
			.session(session)
			.lean();
		for (const sub of subscribers) {
			notes.set(String(sub.userId), {
				...base,
				message: `${me.name} commented: "${quote(content)}"`,
				recipientId: sub.userId,
				title: "New Comment",
				type: "forum.comment",
			});
		}
		for (const target of mentions.values()) {
			notes.set(target.userId, {
				...base,
				message: `${me.name} has mentioned you in a forum comment.`,
				recipientId: target.userId,
				title: "New Mention",
				type: "forum.mention",
			});
		}
		if (parent) {
			notes.set(String(parent.authorId), {
				...base,
				message: `${me.name} replied to your comment: "${quote(content)}"`,
				recipientId: parent.authorId,
				title: "New Reply",
				type: "forum.reply",
			});
		}
		notes.delete(viewer.id);
		await notifyForum([...notes.values()], session);

		const claimed = await claimDailyForumReward(userId, "forumComment", {
			refId: String(commentId),
			session,
		});
		const created = await ForumCommentModel.findById(commentId)
			.session(session)
			.lean<CommentDoc>();
		if (!created) {
			throw commentNotFound();
		}
		return { comment: created, reward: claimed };
	});

	relayToDiscord(
		`${me.name} replied: ${quote(content, 300)}\n${publicUrl(threadHref(thread._id, comment._id))}`
	);
	const [dto] = await hydrate([comment], viewer);
	if (!dto) {
		throw commentNotFound();
	}
	return { comment: dto, reward };
}

async function findComment(id: string): Promise<CommentDoc> {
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

/**
 * Soft delete: author → 1, staff (mod+) → 2 (legacy: author only). A staff
 * delete records the staff member and is written to the staff log as `staff`.
 */
export async function deleteComment(
	viewer: Viewer,
	id: string,
	staff?: StaffActor,
	options: { reason?: string } = {}
): Promise<{ deleted: number }> {
	const comment = await findComment(id);
	// A reason marks a staff console removal: always 2, stored and logged.
	const asStaff = options.reason !== undefined && isMod(viewer);
	let deleted: number;
	if (String(comment.authorId) === viewer.id && !asStaff) {
		deleted = FORUM_DELETED.author;
	} else if (isMod(viewer)) {
		deleted = FORUM_DELETED.admin;
	} else {
		throw new ForumError(
			403,
			"FORBIDDEN",
			"You can only delete your own comments."
		);
	}
	await withTransaction(async (session) => {
		const res = await ForumCommentModel.updateOne(
			{ _id: comment._id, deleted: FORUM_DELETED.none },
			{ $set: forumDeletedFields(viewer, deleted, options.reason) },
			{ session }
		);
		if (res.modifiedCount !== 1) {
			throw commentNotFound();
		}
		if (deleted === FORUM_DELETED.admin) {
			await logStaffAction(
				staff ?? { id: viewer.id, name: viewer.id, steamId: viewer.steamId },
				forumDeleteAction(
					`forum comment ${String(comment._id)} by "${comment.steamId}" in thread ${String(comment.threadId)}`,
					options.reason
				),
				{ session }
			);
		}
		if (!comment.parentId) {
			await ForumThreadModel.updateOne(
				{ _id: comment.threadId, commentCount: { $gt: 0 } },
				{ $inc: { commentCount: -1 } },
				{ session }
			);
		}
	});
	return { deleted };
}

/**
 * Toggle a like (legacy 'liked' | 'disliked'), or set an explicit state when
 * `desired` is given (PUT — safe to retry). The author is notified at most
 * once per (liker, comment), so like/unlike toggling cannot spam.
 */
export async function toggleCommentLike(
	viewer: Viewer,
	id: string,
	desired?: boolean
): Promise<{ liked: boolean; likes: number }> {
	const comment = await findComment(id);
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
			if (!already) {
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
