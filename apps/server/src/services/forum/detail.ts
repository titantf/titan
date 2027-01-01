// Thread detail (legacy load_thread.php): rendered body, poll, reactions,
// commenter stats and the viewer's permissions.
import type { ThreadDetail } from "@hype/contracts/forum";
import { FORUM_DELETED, ForumCommentModel } from "@hype/db";

import { asShown } from "../../lib/staff-buttons";
import { blockedIdsOf } from "../social/block-checks";
import { cached } from "../stats/cache";
import { answerOf, mayAnswer } from "./answer";
import { isArchived } from "./archive";
import { authorOf, loadAuthors, loadPostCounts } from "./authors";
import { threadNotFound } from "./errors";
import { buildRenderContext, renderForumMarkdown } from "./format";
import type { ObjectId } from "./mongo";
import { notifyLevelOf } from "./notify-level";
import { getPollView } from "./polls";
import { threadReactions } from "./reaction-groups";
import { unreadOf } from "./read-state";
import { goneComments } from "./reply-count";
import {
	findThread,
	isAdmin,
	isMod,
	type ThreadDoc,
	toListItems,
	type Viewer,
} from "./shared";

export type { ReactionGroup, ThreadDetail } from "@hype/contracts/forum";

/** Commenter counts are reused while the thread's comment counter is unchanged. */
export const COMMENTERS_TTL_MS = 5 * 60_000;

/**
 * Per-author comment counts of a thread (top 50 + distinct commenters). The
 * aggregation reads every comment of the thread, so it is cached per thread
 * and keyed by `commentCount` / `lastActivityAt`, which every comment create
 * or delete bumps. Replies under a deleted comment do not show, so they do not
 * count here either. Players the viewer blocked are left out, as in the replies.
 */
async function commenterStats(thread: ThreadDoc, viewer: Viewer | null) {
	const threadId = thread._id;
	const everyone = cached(
		`forum:commenters:${String(threadId)}:${thread.commentCount ?? 0}:${new Date(thread.lastActivityAt ?? 0).getTime()}`,
		COMMENTERS_TTL_MS,
		async () =>
			ForumCommentModel.aggregate<{ _id: ObjectId; n: number }>([
				{
					$match: {
						deleted: FORUM_DELETED.none,
						parentId: { $nin: await goneComments(threadId) },
						threadId,
					},
				},
				{ $group: { _id: "$authorId", n: { $sum: 1 } } },
				{ $sort: { n: -1, _id: 1 } },
			])
	);
	const [counts, blocked] = await Promise.all([
		everyone,
		blockedIdsOf(viewer?.id),
	]);
	const hidden = new Set(blocked.map(String));
	const rows = counts.filter((r) => !hidden.has(String(r._id)));
	const top = rows.slice(0, 50);
	const authors = await loadAuthors(top.map((r) => r._id));
	return {
		commenters: top.map((r) => ({
			author: authorOf(authors, r._id),
			comments: r.n,
		})),
		users: rows.length,
	};
}

/** What the viewer set for the thread (#1232) and has not read yet (#1231). */
async function viewerState(thread: ThreadDoc, viewer: Viewer | null) {
	if (!viewer) {
		return null;
	}
	const [notifyLevel, unread] = await Promise.all([
		notifyLevelOf(thread._id, viewer),
		unreadOf(thread, viewer),
	]);
	return { notifyLevel, unread };
}

function viewerFlags(
	thread: ThreadDoc,
	viewer: Viewer | null,
	own: Awaited<ReturnType<typeof viewerState>>
): ThreadDetail["viewer"] {
	const visible = thread.deleted === FORUM_DELETED.none;
	const archived = isArchived(thread);
	const isAuthor = viewer !== null && String(thread.authorId) === viewer.id;
	const shown = asShown(viewer);
	return {
		canAnswer: visible && mayAnswer(thread, shown),
		canAward:
			viewer !== null && visible && !isAuthor && !thread.locked && !archived,
		canComment: viewer !== null && visible && !thread.locked && !archived,
		canDelete: visible && (isAuthor || isMod(shown)),
		canEdit:
			visible && !archived && (isAdmin(shown) || (isAuthor && !thread.locked)),
		canModerate: visible && isAdmin(shown),
		canReact:
			viewer !== null &&
			visible &&
			!thread.locked &&
			!archived &&
			thread.allowReactions !== false,
		isAuthor,
		signedIn: viewer !== null,
		subscribed: own?.notifyLevel === "watching",
		...own,
	};
}

/** Imported from the old site (its text uses the old markup). */
const isLegacyThread = (thread: ThreadDoc) =>
	thread.legacyId !== undefined && thread.legacyId !== null;

async function visibleExtras(thread: ThreadDoc, viewer: Viewer | null) {
	const [ctx, poll, reactions, commenters, answer] = await Promise.all([
		buildRenderContext(
			[thread.message],
			isLegacyThread(thread) ? [thread.message] : []
		),
		thread.pollId ? getPollView(thread.pollId, viewer?.id) : null,
		thread.allowReactions === false
			? []
			: threadReactions(thread._id, viewer?.id),
		commenterStats(thread, viewer),
		answerOf(thread, viewer),
	]);
	return {
		answer,
		commenters,
		html: renderForumMarkdown(thread.message, ctx, {
			authorId: thread.authorId,
			legacy: isLegacyThread(thread),
		}),
		poll,
		reactions,
	};
}

const HIDDEN_EXTRAS = {
	answer: null,
	commenters: { commenters: [], users: 0 },
	html: "",
	poll: null,
	reactions: [],
};

export async function getThreadDetail(
	param: string,
	viewer: Viewer | null
): Promise<ThreadDetail> {
	const thread = await findThread(param, { includeDeleted: true });
	const visible = thread.deleted === FORUM_DELETED.none;
	const [[item], posts, extras, own] = await Promise.all([
		toListItems([thread]),
		loadPostCounts([thread.authorId]),
		visible ? visibleExtras(thread, viewer) : HIDDEN_EXTRAS,
		viewerState(thread, viewer),
	]);
	if (!item) {
		throw threadNotFound();
	}
	return {
		answer: extras.answer,
		poll: extras.poll,
		reactions: extras.reactions,
		stats: {
			commenters: extras.commenters.commenters,
			comments: thread.commentCount ?? 0,
			reactions: item.reactions,
			users: extras.commenters.users,
			views: thread.viewCount ?? 0,
		},
		thread: {
			...item,
			allowReactions: thread.allowReactions !== false,
			author: {
				...item.author,
				posts: posts.get(String(thread.authorId)) ?? 0,
			},
			awards: visible ? item.awards : undefined,
			deleted: thread.deleted,
			editedAt: thread.editedAt
				? new Date(thread.editedAt).toISOString()
				: null,
			excerpt: visible ? item.excerpt : "",
			html: extras.html,
			message: visible ? thread.message : "",
			tags: visible ? item.tags : [],
			title: visible ? item.title : "",
		},
		viewer: viewerFlags(thread, viewer, own),
	};
}
