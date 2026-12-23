// Thread detail (legacy load_thread.php): rendered body, poll, reactions,
// commenter stats and the viewer's permissions.
import type { ReactionGroup, ThreadDetail } from "@hype/contracts/forum";
import {
	FORUM_DELETED,
	ForumCommentModel,
	ForumReactionModel,
	ForumSubscriptionModel,
} from "@hype/db";

import { asShown } from "../../lib/staff-buttons";
import { cached } from "../stats/cache";
import { answerOf, mayAnswer } from "./answer";
import { isArchived } from "./archive";
import { authorOf, loadAuthors, loadPostCounts } from "./authors";
import { findEmotesByIds } from "./emotes";
import { threadNotFound } from "./errors";
import { buildRenderContext, renderForumMarkdown } from "./format";
import { type ObjectId, Types } from "./mongo";
import { getPollView } from "./polls";
import {
	findThread,
	isAdmin,
	isMod,
	type ThreadDoc,
	toListItems,
	type Viewer,
} from "./shared";

export type { ReactionGroup, ThreadDetail } from "@hype/contracts/forum";

export async function reactionGroups(
	threadId: ObjectId,
	viewerId?: string
): Promise<ReactionGroup[]> {
	const rows = await ForumReactionModel.find({ threadId })
		.select({ emoteId: 1, userId: 1 })
		.limit(5000)
		.lean();
	if (rows.length === 0) {
		return [];
	}
	const [emotes, users] = await Promise.all([
		findEmotesByIds(rows.map((r) => r.emoteId)),
		loadAuthors(rows.map((r) => r.userId)),
	]);
	const groups = new Map<string, ReactionGroup>();
	for (const row of rows) {
		const key = String(row.emoteId);
		const emote = emotes.get(key) ?? {
			id: key,
			image: "",
			mine: false,
			name: "unknown",
		};
		const group = groups.get(key) ?? {
			count: 0,
			emote,
			mine: false,
			reactors: [],
		};
		group.count += 1;
		group.reactors.push(authorOf(users, row.userId).name);
		if (viewerId && String(row.userId) === viewerId) {
			group.mine = true;
		}
		groups.set(key, group);
	}
	return [...groups.values()].sort(
		(a, b) => b.count - a.count || a.emote.name.localeCompare(b.emote.name)
	);
}

/** Commenter counts are reused while the thread's comment counter is unchanged. */
export const COMMENTERS_TTL_MS = 5 * 60_000;

/**
 * Per-author comment counts of a thread (top 50 + distinct commenters). The
 * aggregation reads every comment of the thread, so it is cached per thread
 * and keyed by `commentCount` / `lastActivityAt`, which every comment create
 * or delete bumps.
 */
async function commenterStats(thread: ThreadDoc) {
	const threadId = thread._id;
	const rows = await cached(
		`forum:commenters:${String(threadId)}:${thread.commentCount ?? 0}:${new Date(thread.lastActivityAt ?? 0).getTime()}`,
		COMMENTERS_TTL_MS,
		() =>
			ForumCommentModel.aggregate<{ _id: ObjectId; n: number }>([
				{ $match: { deleted: FORUM_DELETED.none, threadId } },
				{ $group: { _id: "$authorId", n: { $sum: 1 } } },
				{ $sort: { n: -1, _id: 1 } },
			])
	);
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

function viewerFlags(
	thread: ThreadDoc,
	viewer: Viewer | null,
	subscribed: boolean
): ThreadDetail["viewer"] {
	const visible = thread.deleted === FORUM_DELETED.none;
	const archived = isArchived(thread);
	const isAuthor = viewer !== null && String(thread.authorId) === viewer.id;
	const shown = asShown(viewer);
	return {
		canAnswer: visible && mayAnswer(thread, shown),
		canComment: viewer !== null && visible && !thread.locked && !archived,
		canDelete: visible && (isAuthor || isMod(shown)),
		canEdit: visible && !archived && (isAuthor || isAdmin(shown)),
		canModerate: visible && isAdmin(shown),
		isAuthor,
		signedIn: viewer !== null,
		subscribed,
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
		reactionGroups(thread._id, viewer?.id),
		commenterStats(thread),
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
	const [[item], posts, extras, subscribed] = await Promise.all([
		toListItems([thread]),
		loadPostCounts([thread.authorId]),
		visible ? visibleExtras(thread, viewer) : HIDDEN_EXTRAS,
		viewer
			? ForumSubscriptionModel.exists({
					threadId: thread._id,
					userId: new Types.ObjectId(viewer.id),
				})
			: null,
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
			reactions: thread.reactionCount ?? 0,
			users: extras.commenters.users,
			views: thread.viewCount ?? 0,
		},
		thread: {
			...item,
			author: {
				...item.author,
				posts: posts.get(String(thread.authorId)) ?? 0,
			},
			deleted: thread.deleted,
			editedAt: thread.editedAt
				? new Date(thread.editedAt).toISOString()
				: null,
			excerpt: visible ? item.excerpt : "",
			html: extras.html,
			message: visible ? thread.message : "",
		},
		viewer: viewerFlags(thread, viewer, Boolean(subscribed)),
	};
}
