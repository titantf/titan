// Activity feed comments (load_comments, post_comment, delete_comment,
// like_comment) and the single-post participants sidebar.

import { COMMENT_MAX_LENGTH } from "@hype/contracts/social";
import {
	CommentLikeModel,
	CommentModel,
	DELETED,
	mongoose,
	PostLikeModel,
	PostModel,
	PostSubscriptionModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { withTransaction } from "@hype/db/lib/tx";
import { cleanText } from "../../lib/sanitize";
import { absoluteSiteUrl } from "../../lib/site";
import { escapeDiscordText, relayActivity, truncateEscaped } from "./announce";
import { type AuthorSummary, loadAuthors, unknownAuthor } from "./authors";
import {
	contentPlainSource,
	contentText,
	loadContentRenderContext,
	renderContentHtml,
} from "./content-text";
import { claimDaily, type DailyReward } from "./daily";
import { emptyContent, SocialError, socialNotFound } from "./errors";
import { isObjectIdString } from "./ids";
import { notify, notifyMentions, snippet } from "./notify";
import {
	getVisiblePost,
	MAX_SUBSCRIBER_FANOUT,
	recentlyNotified,
	retryOnDuplicate,
	setPostSubscription,
} from "./posts";
import {
	authorLabel,
	type DeleteOptions,
	deletedFields,
	isStaffRemoval,
	logStaffDelete,
} from "./removal";
import { isModerator, type Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;
const validId = isObjectIdString;

/* -------------------------------- comments -------------------------------- */

export interface FeedComment {
	author: AuthorSummary;
	/** Written by the author of the post it is under. */
	byPostAuthor: boolean;
	canDelete: boolean;
	canReport: boolean;
	createdAt: string;
	html: string;
	id: string;
	likeCount: number;
	liked: boolean;
	/** The post's author liked this comment (never set on their own comments). */
	likedByPostAuthor: boolean;
	message: string;
	postId: string;
	/** A reply: the top-level comment it sits under; null for a top-level one. */
	replyTo: string | null;
}

interface CommentLean {
	_id: ObjectIdT;
	authorId: ObjectIdT;
	createdAt: Date;
	/** Imported from the legacy site (its text may still be raw). */
	legacyId?: unknown;
	legacyTextFixedAt?: Date | null;
	likeCount?: number;
	message?: string;
	postId: ObjectIdT;
	replyToId?: ObjectIdT | null;
}

/**
 * For each comment: who wrote the post it is under, and whether that author
 * liked the comment. Posts without a player as author (news) have neither.
 */
async function postAuthorMarks(comments: CommentLean[]) {
	const postIds = new Map(comments.map((c) => [String(c.postId), c.postId]));
	const posts = await PostModel.find({ _id: { $in: [...postIds.values()] } })
		.select("authorId")
		.lean();
	const authorOf = new Map<string, string>();
	for (const post of posts) {
		if (post.authorId) {
			authorOf.set(String(post._id), String(post.authorId));
		}
	}
	const likes =
		authorOf.size > 0
			? await CommentLikeModel.find({
					commentId: { $in: comments.map((c) => c._id) },
					userId: {
						$in: [...new Set(authorOf.values())].map((id) => new ObjectId(id)),
					},
				})
					.select("commentId userId")
					.lean()
			: [];
	const liked = new Set(likes.map((l) => `${l.commentId}:${l.userId}`));
	return (c: CommentLean) => {
		const postAuthor = authorOf.get(String(c.postId));
		const byPostAuthor =
			postAuthor !== undefined && postAuthor === String(c.authorId);
		return {
			byPostAuthor,
			likedByPostAuthor:
				postAuthor !== undefined &&
				!byPostAuthor &&
				liked.has(`${c._id}:${postAuthor}`),
		};
	};
}

export async function serializeComments(
	comments: CommentLean[],
	viewer: Viewer | null
): Promise<FeedComment[]> {
	if (comments.length === 0) {
		return [];
	}
	const viewerId = viewer ? new ObjectId(viewer.id) : null;
	const [authors, marks, liked, text] = await Promise.all([
		loadAuthors(comments.map((c) => c.authorId)),
		postAuthorMarks(comments),
		viewerId
			? CommentLikeModel.find({
					commentId: { $in: comments.map((c) => c._id) },
					userId: viewerId,
				})
					.select("commentId")
					.lean()
			: Promise.resolve([]),
		loadContentRenderContext(comments),
	]);
	const likedSet = new Set(liked.map((l) => String(l.commentId)));
	const moderator = isModerator(viewer);
	return comments.map((c) => {
		const authorId = String(c.authorId);
		const isOwner = Boolean(viewer && viewer.id === authorId);
		return {
			...marks(c),
			author: authors.get(authorId) ?? unknownAuthor(authorId),
			canDelete: isOwner || moderator,
			canReport: Boolean(viewer) && !isOwner,
			createdAt: createdIsoOf(c),
			html: renderContentHtml(c, text),
			id: String(c._id),
			likeCount: c.likeCount ?? 0,
			liked: likedSet.has(String(c._id)),
			message: contentText(c),
			postId: String(c.postId),
			replyTo: c.replyToId ? String(c.replyToId) : null,
		};
	});
}

/**
 * The top-level comment a reply goes under: the one replied to, or, for a
 * reply to a reply, that one's own top-level comment (threads stay one
 * level deep, like Instagram's). It must be a visible comment on the post.
 */
async function replyRoot(
	postId: ObjectIdT,
	replyTo: string
): Promise<ObjectIdT> {
	const target = validId(replyTo)
		? await CommentModel.findOne({
				_id: replyTo,
				deleted: DELETED.visible,
				postId,
			})
				.select("replyToId")
				.lean()
		: null;
	if (!target) {
		throw socialNotFound("The comment you replied to is gone");
	}
	return target.replyToId ?? target._id;
}

/** load_comments.php: visible comments, oldest first. */
export async function listComments(postId: string, viewer: Viewer | null) {
	const post = await getVisiblePost(postId);
	const comments = await CommentModel.find({
		deleted: DELETED.visible,
		postId: post._id,
	})
		.sort("createdAt _id")
		.limit(500)
		.lean();
	return serializeComments(comments, viewer);
}

export interface AddCommentResult {
	comment: FeedComment;
	reward: DailyReward | null;
}

/** post_comment.php: comment, auto-subscribe, notify subscribers + mentions, daily reward. */
export async function addComment(
	viewer: Viewer & { steamId: string },
	postId: string,
	rawContent: string,
	/** The comment this one answers (see replyRoot). */
	replyTo?: string
): Promise<AddCommentResult> {
	const content = cleanText(rawContent, COMMENT_MAX_LENGTH);
	if (!content) {
		throw emptyContent();
	}
	const post = await getVisiblePost(postId);
	const replyToId = replyTo ? await replyRoot(post._id, replyTo) : undefined;
	const authorId = new ObjectId(viewer.id);
	const comment = await withTransaction(async (session) => {
		const [created] = await CommentModel.create(
			[
				{
					authorId,
					authorSteamId: viewer.steamId,
					message: content,
					postId: post._id,
					...(replyToId ? { replyToId } : {}),
				},
			],
			{ session }
		);
		if (!created) {
			throw new Error("Comment not created");
		}
		await PostModel.updateOne(
			{ _id: post._id },
			{ $inc: { commentCount: 1 } },
			{ session }
		);
		return created;
	});
	const reward = await claimDaily(viewer.id, "comment");
	// Legacy post_comment.php relayed the raw reply; it is escaped (no
	// Markdown, links or embeds) so it can not pose as an official message.
	relayActivity(
		`${truncateEscaped(escapeDiscordText(viewer.name), 64)} replied: ${truncateEscaped(escapeDiscordText(content), 1700)} ${absoluteSiteUrl(`/activity/${postId}`)}`,
		{ suppressEmbeds: true }
	);
	// Subscribers (excluding the commenter) get "New Comment"; then auto-subscribe.
	const subscribers = await PostSubscriptionModel.find({
		postId: post._id,
		userId: { $ne: authorId },
	})
		.select("userId")
		.limit(MAX_SUBSCRIBER_FANOUT)
		.lean();
	await notify(
		subscribers.map((s) => ({
			message: `${viewer.name} replied: "${snippet(content)}"`,
			payload: { href: `/activity/${postId}`, postId },
			recipientId: s.userId,
			senderId: authorId,
			title: "New Comment",
			type: "social.comment",
		}))
	);
	await setPostSubscription(viewer, postId, true);
	await notifyMentions({
		authorId,
		authorName: viewer.name,
		context: "comment",
		postId,
		text: content,
	});
	const [serialized] = await serializeComments([comment.toObject()], viewer);
	if (!serialized) {
		throw new Error("Comment serialisation failed");
	}
	return { comment: serialized, reward };
}

/** delete_comment.php (author → 1) + staff removal (2, written to the staff log). */
export async function deleteComment(
	viewer: Viewer,
	commentId: string,
	options: DeleteOptions = {}
): Promise<number> {
	if (!validId(commentId)) {
		throw socialNotFound("Comment not found");
	}
	const comment = await CommentModel.findOne({
		_id: commentId,
		deleted: DELETED.visible,
	}).lean();
	if (!comment) {
		throw socialNotFound("Comment not found");
	}
	const asStaff = isStaffRemoval(viewer, options);
	const isOwner = String(comment.authorId) === viewer.id;
	if (!(isOwner || isModerator(viewer))) {
		throw new SocialError(
			403,
			"PERMISSION",
			"You can only delete your own comments"
		);
	}
	const state = isOwner && !asStaff ? DELETED.author : DELETED.admin;
	await withTransaction(async (session) => {
		const res = await CommentModel.updateOne(
			{ _id: comment._id, deleted: DELETED.visible },
			{ $set: deletedFields(viewer, state, options) },
			{ session }
		);
		if (res.modifiedCount !== 1) {
			return;
		}
		await PostModel.updateOne(
			{ _id: comment.postId, commentCount: { $gt: 0 } },
			{ $inc: { commentCount: -1 } },
			{ session }
		);
		if (state === DELETED.admin) {
			await logStaffDelete(
				viewer,
				`feed comment ${String(comment._id)} by ${authorLabel(comment.authorSteamId, comment.authorId)} on post ${String(comment.postId)}`,
				options,
				session
			);
		}
	});
	return state;
}

/** like_comment.php as an idempotent set. */
export async function setCommentLike(
	viewer: Viewer & { steamId: string },
	commentId: string,
	liked: boolean
): Promise<{ likeCount: number; liked: boolean }> {
	if (!validId(commentId)) {
		throw socialNotFound("Comment not found");
	}
	const comment = await CommentModel.findOne({
		_id: commentId,
		deleted: DELETED.visible,
	}).lean();
	if (!comment) {
		throw socialNotFound("Comment not found");
	}
	const userId = new ObjectId(viewer.id);
	const { changed, likeCount } = await retryOnDuplicate(() =>
		withTransaction(async (session) => {
			const existing = await CommentLikeModel.findOne({
				commentId: comment._id,
				userId,
			})
				.session(session)
				.lean();
			if (liked === Boolean(existing)) {
				const current = await CommentModel.findById(comment._id)
					.session(session)
					.select("likeCount")
					.lean();
				return { changed: false, likeCount: current?.likeCount ?? 0 };
			}
			if (liked) {
				await CommentLikeModel.create(
					[{ commentId: comment._id, steamId: viewer.steamId, userId }],
					{ session }
				);
			} else {
				await CommentLikeModel.deleteOne({
					commentId: comment._id,
					userId,
				}).session(session);
			}
			const updated = await CommentModel.findOneAndUpdate(
				{ _id: comment._id },
				{ $inc: { likeCount: liked ? 1 : -1 } },
				{ returnDocument: "after", session }
			)
				.select("likeCount")
				.lean();
			return { changed: true, likeCount: updated?.likeCount ?? 0 };
		})
	);
	if (
		changed &&
		liked &&
		String(comment.authorId) !== viewer.id &&
		!(await recentlyNotified(
			comment.authorId,
			userId,
			"social.comment_like",
			commentId
		))
	) {
		await notify([
			{
				message: `${viewer.name} liked your comment: "${snippet(contentPlainSource(comment))}"`,
				payload: {
					href: `/activity/${comment.postId}`,
					postId: String(comment.postId),
					targetId: commentId,
				},
				recipientId: comment.authorId,
				senderId: userId,
				title: "New Like",
				type: "social.comment_like",
			},
		]);
	}
	return { likeCount, liked };
}

/** Sidebar of the single post page: likers + commenters grouped by count. */
export async function postParticipants(postId: string) {
	const post = await getVisiblePost(postId);
	const [likes, commenters] = await Promise.all([
		PostLikeModel.find({ postId: post._id })
			.sort("-createdAt")
			.limit(100)
			.select("userId")
			.lean(),
		CommentModel.aggregate<{ _id: ObjectIdT; count: number }>([
			{ $match: { deleted: DELETED.visible, postId: post._id } },
			{ $group: { _id: "$authorId", count: { $sum: 1 } } },
			{ $sort: { count: -1 } },
			{ $limit: 100 },
		]),
	]);
	const authors = await loadAuthors([
		...likes.map((l) => l.userId),
		...commenters.map((c) => c._id),
	]);
	return {
		commenters: commenters.map((c) => ({
			count: c.count,
			user: authors.get(String(c._id)) ?? unknownAuthor(String(c._id)),
		})),
		likers: likes.map(
			(l) => authors.get(String(l.userId)) ?? unknownAuthor(String(l.userId))
		),
	};
}
