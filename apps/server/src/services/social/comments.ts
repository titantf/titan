// Activity feed comments (load_comments, post_comment, delete_comment,
// like_comment) and the single-post participants sidebar.

import { COMMENT_MAX_LENGTH } from "@hype/contracts/social";
import {
	DELETED,
	mongoose,
	PendingReplyModel,
	PostLikeModel,
	PostModel,
	PostSubscriptionModel,
	ReplyModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
	WITH_PAGE_THREADS,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { cleanText } from "../../lib/sanitize";
import { mentionedUserIds } from "../core/mention-links";
import {
	type GuildPostScope,
	guildPostAccess,
	guildPostAudience,
	inAudience,
} from "../guilds/post-access";
import { announceReply } from "./announce";
import { assertNotBlocked, blockersAmong } from "./block-checks";
import {
	type CommentLean,
	type FeedComment,
	type HeldReply,
	serializeComments,
	serializeHeld,
} from "./comment-serialize";
import { contentPlainSource } from "./content-text";
import { claimDaily, type DailyReward } from "./daily";
import {
	emptyContent,
	SocialError,
	socialForbidden,
	socialNotFound,
} from "./errors";
import { isObjectIdString } from "./ids";
import { assertItemsShareable } from "./item-share";
import { commentHref, notify, notifyMentions, snippet } from "./notify";
import { checkPageText, pageOf } from "./page-threads";
import { dropNotices } from "./post-notices";
import {
	recentlyNotified,
	retryOnDuplicate,
	setPostSubscription,
} from "./post-reactions";
import {
	authorLabel,
	type DeleteOptions,
	deletedFields,
	isStaffRemoval,
	logStaffDelete,
	removalXp,
} from "./removal";
import { notifyAnswered } from "./reply-notice";
import { checkReply } from "./reply-rules";
import { findReplyTarget, placeOf, type ReplyTarget } from "./reply-target";
import { isModerator, type Viewer } from "./viewer";
import { getVisibleThread } from "./visible-post";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;
const validId = isObjectIdString;

/** Max subscribers notified per comment (legacy fan-out was unbounded). */
export const MAX_SUBSCRIBER_FANOUT = 500;

/* -------------------------------- comments -------------------------------- */

type VisiblePost = Awaited<ReturnType<typeof getVisibleThread>>;

/** The comment a player answers: visible, and neither blocked the other. */
async function targetOf(
	postId: ObjectIdT,
	replyTo: string,
	viewerId: string
): Promise<ReplyTarget> {
	const target = validId(replyTo)
		? await findReplyTarget(postId, [new ObjectId(replyTo)])
		: null;
	if (!target) {
		throw socialNotFound("The comment you replied to is gone");
	}
	if (String(target.authorId) !== viewerId) {
		await assertNotBlocked(viewerId, target.authorId);
	}
	return target;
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
	/** The comment or reply this one answers (#1416). */
	replyTo?: string
): Promise<AddCommentResult> {
	const content = cleanText(rawContent, COMMENT_MAX_LENGTH);
	if (!content) {
		throw emptyContent();
	}
	const post = await getVisibleThread(postId, viewer, "write");
	checkPageText(post, content);
	// The post's reply setting (#788): refused, or held for its author.
	const { awaitsApproval } = await checkReply(post, viewer.id);
	await assertItemsShareable(viewer.id, content);
	const target = replyTo ? await targetOf(post._id, replyTo, viewer.id) : null;
	if (awaitsApproval) {
		return {
			comment: await holdReply(viewer, post, content, target),
			reward: null,
		};
	}
	const { comment, reward } = await publishComment(viewer, post, content, {
		target,
	});
	const [serialized] = await serializeComments([comment], viewer);
	if (!serialized) {
		throw new Error("Comment serialisation failed");
	}
	return { comment: serialized, reward };
}

/** Keeps a reply for the post author's approval and tells them (#788). */
async function holdReply(
	viewer: Viewer & { steamId: string },
	post: VisiblePost,
	content: string,
	target: ReplyTarget | null
): Promise<FeedComment> {
	const [held] = await PendingReplyModel.create([
		{
			authorId: new ObjectId(viewer.id),
			authorSteamId: viewer.steamId,
			message: content,
			postId: post._id,
			...placeOf(target),
		},
	]);
	if (!held) {
		throw new Error("Reply not held");
	}
	if (post.authorId) {
		await notify([
			{
				message: `${viewer.name} wants to reply: "${snippet(content)}"`,
				payload: {
					commentId: String(held._id),
					href: `/activity/${String(post._id)}#comment-${String(held._id)}`,
					postId: String(post._id),
				},
				recipientId: post.authorId,
				senderId: viewer.id,
				title: "Reply to approve",
				type: "social.comment",
			},
		]);
	}
	const [comment] = await serializeHeld([held.toObject() as HeldReply], viewer);
	if (!comment) {
		throw new Error("Held reply serialisation failed");
	}
	return comment;
}

/** What the players who follow a post, or own a page (#1636), hear. */
async function newCommentNotice(
	writer: Viewer,
	post: VisiblePost,
	comment: { _id: ObjectIdT; message?: string }
) {
	const page = await pageOf(post);
	const postId = String(post._id);
	const text = `"${snippet(comment.message ?? "")}"`;
	return {
		message: page
			? `${writer.name} commented on ${page.title}: ${text}`
			: `${writer.name} replied: ${text}`,
		payload: {
			commentId: String(comment._id),
			href: commentHref({ onPage: Boolean(page), postId }, comment._id),
			postId,
		},
	};
}

/**
 * Writes a comment and what follows it: the post's count, the daily task,
 * the Discord line, the notifications and the writer's subscription. Also
 * how an approved reply comes in (pending-replies), at the time it was written.
 */
export async function publishComment(
	writer: Viewer & { steamId: string },
	post: VisiblePost,
	content: string,
	at: {
		/** Who let a held reply in: they read it already. */
		approvedBy?: string;
		/** Runs in the comment's transaction: when it throws, nothing is written. */
		claim?: (session: mongoose.ClientSession) => Promise<void>;
		createdAt?: Date;
		target?: ReplyTarget | null;
	} = {}
): Promise<{ comment: CommentLean; reward: DailyReward | null }> {
	const postId = String(post._id);
	const viewer = writer;
	const target = at.target ?? null;
	const authorId = new ObjectId(viewer.id);
	const comment = await withTransaction(async (session) => {
		await at.claim?.(session);
		const [created] = await ReplyModel.create(
			[
				{
					authorId,
					authorSteamId: viewer.steamId,
					message: content,
					postId: post._id,
					...(at.createdAt ? { createdAt: at.createdAt } : {}),
					...placeOf(target),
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
		if (target) {
			await ReplyModel.updateOne(
				{ _id: target.inReplyToId },
				{ $inc: { commentCount: 1 } },
				{ session }
			);
		}
		return created;
	});
	// A guild-only post stays in the guild: no daily task, no Discord line, and
	// only the members it has now hear about the comment. A page few may read
	// pays no daily task either. A page (#1636) has no Discord line, nor has the
	// guestbook of a private profile: only what anyone can read goes there.
	const audience = await guildPostAudience(post);
	const onPage = Boolean(post.pageType);
	const kept = post.guildOnly || (onPage && audience !== null);
	const reward = kept ? null : await claimDaily(viewer.id, "comment");
	if (audience === null && !onPage) {
		const { _id: commentId } = comment;
		announceReply({ authorName: viewer.name, commentId, content, postId });
	}
	// Subscribers (excluding the commenter) get "New Comment"; then
	// auto-subscribe. A subscriber the comment mentions gets the mention alone,
	// and the player it answers gets "New Reply" alone (#1416).
	const mentioned = await mentionedUserIds(content);
	const answered = await notifyAnswered({
		approvedBy: at.approvedBy,
		audience,
		commentId: comment._id,
		content,
		mentioned,
		onPage,
		postId,
		target,
		writer,
	});
	const subscribers = await PostSubscriptionModel.find({
		postId: post._id,
		userId: {
			$ne: authorId,
			...(audience ? { $in: audience } : {}),
			$nin: [
				...mentioned,
				...answered,
				...(at.approvedBy ? [new ObjectId(at.approvedBy)] : []),
			],
		},
	})
		.select("userId")
		.limit(MAX_SUBSCRIBER_FANOUT)
		.lean();
	// Nor does a player who blocked the writer (#216).
	const blockers = await blockersAmong(
		authorId,
		subscribers.map((s) => s.userId)
	);
	const notice = await newCommentNotice(viewer, post, comment);
	await notify(
		subscribers
			.filter((s) => !blockers.has(String(s.userId)))
			.map((s) => ({
				...notice,
				recipientId: s.userId,
				senderId: authorId,
				title: "New Comment",
				type: "social.comment",
			}))
	);
	// A page's comments are not followed (#1636): its owner hears of all of
	// them, the others of the answers to their own.
	if (!onPage) {
		const subscribing = setPostSubscription(viewer, postId, true);
		// An approved reply's writer may have left a guild-only post's guild.
		await (at.createdAt ? subscribing.catch(() => false) : subscribing);
	}
	await notifyMentions({
		audience,
		authorId,
		authorName: viewer.name,
		commentId: comment._id,
		context: target ? "reply" : "comment",
		except: at.approvedBy,
		onPage,
		postId,
		text: content,
	});
	return { comment: comment.toObject() as CommentLean, reward };
}

/** Visible comment, or null. */
export const findComment = async (commentId: string) =>
	validId(commentId)
		? await ReplyModel.findOne({
				_id: commentId,
				deleted: DELETED.visible,
			}).lean<CommentLean & { authorSteamId?: string | null }>()
		: null;

/** What a comment's post says about who may read it (empty: the row is gone). */
const scopeOf = async (comment: {
	postId: ObjectIdT;
}): Promise<GuildPostScope> =>
	(await PostModel.findById(
		comment.postId,
		"guestbookOfId guildId guildOnly pageId pageType",
		{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK, ...WITH_PAGE_THREADS }
	).lean()) ?? {};

/** delete_comment.php (author → 1) + staff removal (2, written to the staff log). */
export async function deleteComment(
	viewer: Viewer,
	commentId: string,
	options: DeleteOptions = {}
): Promise<number> {
	const comment = await findComment(commentId);
	if (!comment) {
		throw socialNotFound("Comment not found");
	}
	const asStaff = isStaffRemoval(viewer, options);
	const isOwner = String(comment.authorId) === viewer.id;
	if (!(isOwner || isModerator(viewer))) {
		if ((await guildPostAccess(await scopeOf(comment), viewer)) === "none") {
			throw socialNotFound("Comment not found");
		}
		throw new SocialError(
			403,
			"PERMISSION",
			"You can only delete your own comments"
		);
	}
	const state = isOwner && !asStaff ? DELETED.author : DELETED.admin;
	const removed = await withTransaction(async (session) => {
		const res = await ReplyModel.updateOne(
			{ _id: comment._id, deleted: DELETED.visible },
			{ $set: deletedFields(viewer, state, options) },
			{ session }
		);
		if (res.modifiedCount !== 1) {
			return false;
		}
		await dropNotices({ commentId, postId: comment.postId }, session);
		await PostModel.updateOne(
			{ _id: comment.postId, commentCount: { $gt: 0 } },
			{ $inc: { commentCount: -1 } },
			{ session }
		);
		if (comment.inReplyToId) {
			await ReplyModel.updateOne(
				{ _id: comment.inReplyToId, commentCount: { $gt: 0 } },
				{ $inc: { commentCount: -1 } },
				{ session }
			);
		}
		if (state === DELETED.admin) {
			await logStaffDelete(
				viewer,
				`feed comment ${String(comment._id)} by ${authorLabel(comment.authorSteamId, comment.authorId)} on post ${String(comment.postId)}`,
				options,
				{ content: "comment", id: String(comment._id), session }
			);
		}
		return state === DELETED.admin;
	});
	if (removed) {
		await removalXp(viewer, "comment", comment._id, comment);
	}
	return state;
}

/** like_comment.php as an idempotent set. */
export async function setCommentLike(
	viewer: Viewer & { steamId: string },
	commentId: string,
	liked: boolean
): Promise<{ likeCount: number; liked: boolean }> {
	const comment = await findComment(commentId);
	const scope: GuildPostScope = comment ? await scopeOf(comment) : {};
	const access = comment ? await guildPostAccess(scope, viewer) : "none";
	if (!comment || access === "none") {
		throw socialNotFound("Comment not found");
	}
	if (access === "read") {
		throw socialForbidden("Only members of the guild can like this comment");
	}
	const userId = new ObjectId(viewer.id);
	const { changed, likeCount } = await retryOnDuplicate(() =>
		withTransaction(async (session) => {
			const existing = await PostLikeModel.findOne({
				postId: comment._id,
				userId,
			})
				.session(session)
				.lean();
			if (liked === Boolean(existing)) {
				const current = await ReplyModel.findById(comment._id)
					.session(session)
					.select("likeCount")
					.lean();
				return { changed: false, likeCount: current?.likeCount ?? 0 };
			}
			if (liked) {
				await PostLikeModel.create(
					[{ postId: comment._id, steamId: viewer.steamId, userId }],
					{ session }
				);
			} else {
				await PostLikeModel.deleteOne({
					postId: comment._id,
					userId,
				}).session(session);
			}
			const updated = await ReplyModel.findOneAndUpdate(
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
		inAudience(await guildPostAudience(scope), comment.authorId) &&
		(await blockersAmong(userId, [comment.authorId])).size === 0 &&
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
					href: commentHref(
						{ onPage: Boolean(scope.pageType), postId: comment.postId },
						commentId
					),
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
