// Thread comments (legacy thread_comment.php, like_forum_comment.php,
// delete_forum_comment.php and the comment list of load_thread.php).
import type {
	CreateCommentResponse,
	ForumCommentList,
	ForumReplySort,
} from "@hype/contracts/forum";
import {
	FORUM_DELETED,
	FORUM_SCORE,
	ForumCommentModel,
	ForumSubscriptionModel,
	ForumThreadModel,
} from "@hype/db";
import { cursorFilter, cursorPage, cursorRange } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { mentionedUserIds } from "../core/mention-links";
import { blockedIdsOf, blockersAmong } from "../social/block-checks";
import { assertItemsShareable } from "../social/item-share";
import { withFolds } from "../support/reported-comments";
import { dropAnswer } from "./answer";
import { assertNotArchived, NOT_ARCHIVED } from "./archive";
import { authorOf, loadAuthors } from "./authors";
import { type CommentDoc, type CommentThread, hydrate } from "./comment-dto";
import { findComment } from "./comment-likes";
import { COMMENT_ORDER, latestReplyId } from "./comment-order";
import { commentNotFound, ForumError } from "./errors";
import { extractReplyToken } from "./format";
import { settleLastActivity } from "./last-activity";
import { type ObjectId, Types } from "./mongo";
import {
	type ForumNotificationInput,
	notifyForum,
	postReplyToDiscord,
	quote,
} from "./notify";
import { ensureSubscribed } from "./notify-level";
import { withoutQuotes } from "./quoted";
import {
	dropNotices,
	forumDeleteAction,
	forumDeletedFields,
	removalXp,
	tellRemoved,
} from "./removal";
import { countReplies, settleReplyCount } from "./reply-count";
import { claimDailyForumReward } from "./rewards";
import { findThread, idFilter, isMod, type Viewer } from "./shared";

export type { ForumComment as CommentDto } from "@hype/contracts/forum";
export {
	COMMENT_HTML_MAX_CHARS,
	COMMENT_HTML_MAX_ENTRIES,
	COMMENT_HTML_TTL_MS,
	clearCommentHtmlCache,
	commentHtmlCacheSize,
	renderCommentHtml,
} from "./comment-html";
export {
	COMMENT_LIKE_NOTIFY_WINDOW_MS,
	toggleCommentLike,
} from "./comment-likes";

/** Top-level comments per page when the client does not ask (old clients). */
export const COMMENTS_DEFAULT_LIMIT = 100;
export const COMMENTS_MAX_LIMIT = 100;
/** Replies loaded for one page of top-level comments. */
export const COMMENTS_MAX_REPLIES = 1000;

/**
 * One page of top-level comments (cursor; oldest first unless `sort` says
 * newest or most liked, #1237) with all their replies in one flat list each
 * (date ASC; `inReplyTo` nests them, #224). `total` counts every reply that
 * shows in the thread, at any depth, `latestId` is its newest reply (first page). Reads are bounded by the page: the
 * old list loaded, hydrated and rendered up to 2,000 comments per request and
 * silently dropped the rest. `focus` (a "Continue thread" link) returns only
 * the top-level comment that comment sits under, and `topLevel`.
 */
export async function listComments(
	param: string,
	viewer: Viewer | null,
	page: {
		cursor?: string;
		focus?: string;
		limit?: number;
		sort?: ForumReplySort;
	} = {}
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
	if (page.focus) {
		const [root, topLevel, total, blocked] = await Promise.all([
			focusRoot(thread._id, page.focus),
			ForumCommentModel.countDocuments(topFilter),
			countReplies(thread._id),
			blockedIdsOf(viewer?.id),
		]);
		const shown = shownFilter(blocked);
		const items = await withReplies(root.filter(shown), shown, viewer, thread);
		return { items, nextCursor: null, topLevel, total };
	}
	const { cursorValue, direction, field, hint } =
		COMMENT_ORDER[page.sort ?? "oldest"];
	const [docs, total, blocked] = await Promise.all([
		ForumCommentModel.find(
			{
				...topFilter,
				...cursorRange(page.cursor, field, direction),
				...cursorFilter(page.cursor, field, direction),
			},
			null,
			hint ? { hint } : {}
		)
			.sort({ [field]: direction, _id: direction })
			.limit(limit + 1)
			.lean<CommentDoc[]>(),
		countReplies(thread._id),
		blockedIdsOf(viewer?.id),
	]);
	const pageRows = cursorPage(docs, limit, (d) => ({
		id: d._id,
		v: cursorValue(d),
	}));
	const { nextCursor } = pageRows;
	// Comments by players the viewer blocked are left out (#216); the cursor
	// stays on the rows read, so a run of them is still paged past.
	const shown = shownFilter(blocked);
	const top = pageRows.items.filter(shown);
	const [items, latestId] = await Promise.all([
		withReplies(top, shown, viewer, thread),
		page.cursor ? undefined : latestReplyId(thread._id, shown),
	]);
	return {
		items,
		...(latestId === undefined ? {} : { latestId }),
		nextCursor,
		total,
	};
}

/** Leaves out comments by players the viewer blocked (#216). */
function shownFilter(
	blocked: readonly unknown[]
): (d: Pick<CommentDoc, "authorId">) => boolean {
	const hidden = new Set(blocked.map(String));
	return (d) => !hidden.has(String(d.authorId));
}

/** The visible top-level comment `id` sits under (or is), as a list. */
async function focusRoot(
	threadId: ObjectId,
	id: string
): Promise<CommentDoc[]> {
	const filter = idFilter(id);
	const focus = filter
		? await ForumCommentModel.findOne({ ...filter, threadId })
				.select({ parentId: 1 })
				.lean<Pick<CommentDoc, "_id" | "parentId">>()
		: null;
	if (!focus) {
		return [];
	}
	const root = await ForumCommentModel.findOne({
		_id: focus.parentId ?? focus._id,
		deleted: FORUM_DELETED.none,
		threadId,
	}).lean<CommentDoc>();
	return root ? [root] : [];
}

/** Top-level comments as DTOs, each with its replies (folds applied). */
async function withReplies(
	top: CommentDoc[],
	shown: (d: CommentDoc) => boolean,
	viewer: Viewer | null,
	thread: CommentThread
) {
	const replies = top.length
		? await ForumCommentModel.find({
				deleted: FORUM_DELETED.none,
				parentId: { $in: top.map((d) => d._id) },
			})
				.sort({ createdAt: 1, _id: 1 })
				.limit(COMMENTS_MAX_REPLIES)
				.lean<CommentDoc[]>()
				.then((rows) => rows.filter(shown))
		: [];
	const dtos = await withFolds(
		"forum_comment",
		await hydrate([...top, ...replies], viewer, thread),
		viewer?.id ?? null
	);
	const items = dtos.slice(0, top.length);
	const byId = new Map(items.map((d) => [d.id, d]));
	for (const reply of dtos.slice(top.length)) {
		if (reply.parentId) {
			byId.get(reply.parentId)?.replies.push(reply);
		}
	}
	return items;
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
	// Under a deleted comment nothing shows, so an answer there is lost.
	const hidden =
		parent?.parentId &&
		!(await ForumCommentModel.exists({
			_id: parent.parentId,
			deleted: FORUM_DELETED.none,
		}));
	if (!parent || hidden) {
		throw new ForumError(
			400,
			"INVALID_REPLY",
			"The comment you reply to no longer exists."
		);
	}
	return parent;
}

/**
 * Post a comment. Legacy rules: `!reply <id>` (or `replyTo`) answers a
 * comment or reply (any depth, #224), +15 trending score, auto-subscribe, notifications for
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
	assertNotArchived(thread);
	if (thread.locked) {
		throw new ForumError(
			403,
			"THREAD_LOCKED",
			"This thread is locked. No further replies allowed."
		);
	}
	const parent = replyTo ? await findReplyParent(thread._id, replyTo) : null;
	await assertItemsShareable(viewer.id, content);
	const userId = new Types.ObjectId(viewer.id);
	const [authors, mentions] = await Promise.all([
		loadAuthors([userId]),
		// A name in a quote (#1233) was told about it the first time.
		mentionedUserIds(withoutQuotes(content)),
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
			// Under the top-level comment; a reply to a reply also keeps which
			// one it answers, so the branch nests at any depth (#224).
			doc.parentId = parent.parentId ?? parent._id;
			if (parent.parentId) {
				doc.inReplyToId = parent._id;
			}
		}
		await ForumCommentModel.create([doc], { session });
		const commentCount = await countReplies(thread._id, session);
		const bumped = await ForumThreadModel.updateOne(
			{
				...NOT_ARCHIVED,
				_id: thread._id,
				deleted: FORUM_DELETED.none,
				locked: false,
			},
			{
				$inc: { score: FORUM_SCORE.comment },
				$set: { commentCount, lastActivityAt: now },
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
		for (const mentioned of mentions) {
			notes.set(String(mentioned), {
				...base,
				message: `${me.name} has mentioned you in a forum comment.`,
				recipientId: mentioned,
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
		// Nobody who blocked the writer hears from them (#216).
		for (const blocker of await blockersAmong(userId, [...notes.keys()])) {
			notes.delete(blocker);
		}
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

	postReplyToDiscord({
		authorName: me.name,
		commentId: comment._id,
		content,
		threadId: thread._id,
		threadTitle: thread.title,
	});
	const [dto] = await hydrate([comment], viewer, thread);
	if (!dto) {
		throw commentNotFound();
	}
	return { comment: dto, reward };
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
		await dropNotices(comment.threadId, session, comment._id);
		if (deleted === FORUM_DELETED.admin) {
			await logStaffAction(
				staff ?? { id: viewer.id, name: viewer.id, steamId: viewer.steamId },
				forumDeleteAction(
					`forum comment ${String(comment._id)} by "${comment.steamId}" in thread ${String(comment.threadId)}`,
					options.reason
				),
				{
					on: {
						target: `reply:${String(comment._id)}`,
						undo: { id: String(comment._id), kind: "reply" },
					},
					session,
				}
			);
			const { threadId } = comment;
			const thread = await findThread(String(threadId), {
				includeDeleted: true,
				session,
			});
			await tellRemoved(
				viewer,
				{
					authorId: comment.authorId,
					commentId: comment._id,
					threadId,
					threadTitle: thread.title,
				},
				session
			);
		}
		await settleReplyCount(comment.threadId, session);
		await settleLastActivity(comment.threadId, session);
		await dropAnswer(comment, session);
	});
	await removalXp(viewer, deleted, "forum_comment", comment);
	return { deleted };
}
