// Cross-package profile sections (read-only): forum threads tab
// (load_user_threads.php), forum activity counts, casino statistics, chat log.
// Also forum threads interleaved into the activity feed (load_posts.php).

import {
	ChatMessageModel,
	CoinflipModel,
	ForumCategoryModel,
	ForumCommentLikeModel,
	ForumCommentModel,
	ForumReactionModel,
	ForumSubscriptionModel,
	ForumThreadModel,
	JackpotModel,
	LotteryModel,
	mongoose,
	SafeModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";

import { buildRenderContext, forumExcerpt } from "../forum/format";
import { type AuthorSummary, loadAuthors, unknownAuthor } from "./authors";
import { blockedIdsOf, notByBlocked } from "./block-checks";
import type { Viewer } from "./viewer";

type ObjectIdT = mongoose.Types.ObjectId;

/** Legacy: profile tab excerpt 130 chars; home feed 200 chars. */
export const PROFILE_THREAD_EXCERPT = 130;
export const FEED_THREAD_EXCERPT = 200;

export interface ThreadCard {
	author: AuthorSummary;
	commentCount: number;
	createdAt: string;
	excerpt: string;
	id: string;
	lastActivityAt: string;
	locked: boolean;
	pinned: boolean;
	poll: boolean;
	tags: { color: string; id: string; name: string }[];
	title: string;
	viewCount: number;
}

interface ThreadLean {
	_id: ObjectIdT;
	authorId: ObjectIdT;
	commentCount?: number;
	createdAt: Date;
	lastActivityAt?: Date;
	/** Set on threads imported from the old site. */
	legacyId?: number | null;
	locked?: boolean;
	message?: string;
	pinned?: boolean;
	pollId?: ObjectIdT | null;
	tagIds?: ObjectIdT[];
	title: string;
	viewCount?: number;
}

const THREAD_FIELDS =
	"authorId legacyId title message createdAt lastActivityAt commentCount viewCount locked pinned pollId tagIds";

async function toThreadCards(
	threads: ThreadLean[],
	excerptLength: number
): Promise<ThreadCard[]> {
	const tagIds = [
		...new Set(threads.flatMap((t) => (t.tagIds ?? []).map(String))),
	];
	const isLegacy = (t: ThreadLean) => typeof t.legacyId === "number";
	const [authors, tags, context] = await Promise.all([
		loadAuthors(threads.map((t) => t.authorId)),
		tagIds.length > 0
			? ForumCategoryModel.find({ _id: { $in: tagIds } })
					.select("name color")
					.lean()
			: Promise.resolve([]),
		buildRenderContext(
			threads.map((t) => t.message ?? ""),
			threads.filter(isLegacy).map((t) => t.message ?? "")
		),
	]);
	const tagById = new Map(
		tags.map((t) => [
			String(t._id),
			{ color: t.color ?? "", id: String(t._id), name: t.name },
		])
	);
	return threads.map((t) => ({
		author:
			authors.get(String(t.authorId)) ?? unknownAuthor(String(t.authorId)),
		commentCount: t.commentCount ?? 0,
		createdAt: createdIsoOf(t),
		excerpt: forumExcerpt(t.message ?? "", excerptLength, context, {
			legacy: isLegacy(t),
		}),
		id: String(t._id),
		lastActivityAt: (t.lastActivityAt ?? t.createdAt).toISOString(),
		locked: Boolean(t.locked),
		pinned: Boolean(t.pinned),
		poll: Boolean(t.pollId),
		tags: (t.tagIds ?? [])
			.map((id) => tagById.get(String(id)))
			.filter((x): x is NonNullable<typeof x> => Boolean(x)),
		title: t.title,
		viewCount: t.viewCount ?? 0,
	}));
}

/** load_user_threads.php: non-deleted threads by the user, newest first. */
export async function listUserThreads(
	userId: ObjectIdT,
	{ page, limit, category }: { page: number; limit: number; category?: string },
	viewer: Viewer | null = null
) {
	const filter: Record<string, unknown> = {
		// None of them for a viewer who blocked this player (#1313).
		$and: [notByBlocked("authorId", await blockedIdsOf(viewer?.id))],
		authorId: userId,
		deleted: 0,
	};
	if (category && mongoose.Types.ObjectId.isValid(category)) {
		filter.tagIds = new mongoose.Types.ObjectId(category);
	}
	const [docs, total] = await Promise.all([
		ForumThreadModel.find(filter)
			.sort("-createdAt -_id")
			.skip((page - 1) * limit)
			.limit(limit)
			.select(THREAD_FIELDS)
			.lean<ThreadLean[]>(),
		ForumThreadModel.countDocuments(filter),
	]);
	return {
		items: await toThreadCards(docs, PROFILE_THREAD_EXCERPT),
		limit,
		page,
		pages: Math.max(1, Math.ceil(total / limit)),
		total,
	};
}

export interface WindowThreads {
	/**
	 * Set when the window has more threads than the limit: when the first one
	 * that is not in `threads` was made. The feed page has to end here.
	 */
	cut: Date | null;
	threads: ThreadCard[];
}

/**
 * load_posts.php interleave: forum threads created inside the time window of a
 * feed page (first page: newer than the oldest post; later pages: also no newer
 * than the end of the page before; last page, without `oldest`: every older
 * one). Threads by players the viewer blocked are left out.
 */
export async function threadsInWindow(
	oldest: Date | undefined,
	newest: Date | null,
	viewer: Viewer | null,
	limit = 30
): Promise<WindowThreads> {
	const createdAt: Record<string, Date> = { $gt: oldest ?? new Date(0) };
	if (newest) {
		createdAt.$lte = newest;
	}
	const docs = await ForumThreadModel.find({
		createdAt,
		deleted: 0,
		...notByBlocked("authorId", await blockedIdsOf(viewer?.id)),
	})
		.sort("-createdAt -_id")
		.limit(limit + 1)
		.select(THREAD_FIELDS)
		.lean<ThreadLean[]>();
	const cut = docs[limit]?.createdAt ?? null;
	const newer = cut ? docs.filter((doc) => doc.createdAt > cut) : docs;
	// All of one moment (an import): a page can't end between them.
	const stuck = newer.length === 0;
	return {
		cut: stuck ? null : cut,
		threads: await toThreadCards(
			stuck ? docs.slice(0, limit) : newer,
			FEED_THREAD_EXCERPT
		),
	};
}

export interface ForumActivityCounts {
	forumCommentLiked: number;
	forumCommentLikes: number;
	forumComments: number;
	forumThreadReactions: number;
	threads: number;
	threadsReacted: number;
	threadsSubscribed: number;
}

/** Most players never used the forum: no ids, nothing to ask (#1459). */
const countOf = async <Id>(
	ids: Id[],
	count: ($in: Id[]) => PromiseLike<number>
): Promise<number> => (ids.length > 0 ? await count(ids) : 0);

/**
 * Forum part of the legacy Activity Score. "Received" counters
 * (forumThreadReactions / forumCommentLikes) count reactions/likes others gave
 * on the user's content (the legacy query only counted self-reactions — bug).
 */
export async function forumActivityCounts(
	userId: ObjectIdT
): Promise<ForumActivityCounts> {
	const [ownThreadIds, ownCommentIds, subscribedIds, reactedIds, likedIds] =
		await Promise.all([
			ForumThreadModel.find({ authorId: userId, deleted: 0 }).distinct("_id"),
			ForumCommentModel.find({ authorId: userId, deleted: 0 }).distinct("_id"),
			ForumSubscriptionModel.find({ userId }).distinct("threadId"),
			ForumReactionModel.find({ userId }).distinct("threadId"),
			ForumCommentLikeModel.find({ userId }).distinct("commentId"),
		]);
	const [
		threadsSubscribed,
		threadsReacted,
		forumCommentLiked,
		reactionsReceived,
		likesReceived,
	] = await Promise.all([
		countOf(subscribedIds, ($in) =>
			ForumThreadModel.countDocuments({ _id: { $in }, deleted: 0 })
		),
		countOf(reactedIds, ($in) =>
			ForumThreadModel.countDocuments({ _id: { $in }, deleted: 0 })
		),
		countOf(likedIds, ($in) =>
			ForumCommentModel.countDocuments({ _id: { $in }, deleted: 0 })
		),
		countOf(ownThreadIds, ($in) =>
			ForumReactionModel.countDocuments({
				threadId: { $in },
				userId: { $ne: userId },
			})
		),
		countOf(ownCommentIds, ($in) =>
			ForumCommentLikeModel.countDocuments({
				commentId: { $in },
				userId: { $ne: userId },
			})
		),
	]);
	return {
		forumCommentLiked,
		forumCommentLikes: likesReceived,
		forumComments: ownCommentIds.length,
		forumThreadReactions: reactionsReceived,
		threads: ownThreadIds.length,
		threadsReacted,
		threadsSubscribed,
	};
}

export interface CasinoStats {
	coinflipLosses: number;
	coinflipTotal: number;
	coinflipWinRate: number;
	coinflipWins: number;
	jackpotWins: number;
	lotteriesWon: number;
	safesOpened: number;
}

/** profiles.php casino statistics (win rate fixed to a real percentage). */
export async function casinoStats(userId: ObjectIdT): Promise<CasinoStats> {
	const [coinflipWins, coinflipTotal, jackpotWins, safesOpened, lotteriesWon] =
		await Promise.all([
			CoinflipModel.countDocuments({ ended: true, winnerId: userId }),
			// An open one is not played yet, so it is no loss (#4317).
			CoinflipModel.countDocuments({
				$or: [{ hostId: userId }, { participantId: userId }],
				ended: true,
			}),
			JackpotModel.countDocuments({ ended: true, winnerId: userId }),
			SafeModel.countDocuments({ winnerId: userId }),
			LotteryModel.countDocuments({ winnerId: userId }),
		]);
	return {
		coinflipLosses: Math.max(0, coinflipTotal - coinflipWins),
		coinflipTotal,
		coinflipWinRate:
			coinflipTotal > 0
				? Math.round((coinflipWins / coinflipTotal) * 1000) / 10
				: 0,
		coinflipWins,
		jackpotWins,
		lotteriesWon,
		safesOpened,
	};
}

/** profiles.php Chat tab (staff only): last 50 chat messages, team chat and bubbles of the player. */
export async function recentChat(steamId: string) {
	const rows = await ChatMessageModel.find({ steamId })
		.sort("-createdAt")
		.limit(50)
		.select("bubble createdAt map message serverName teamOnly")
		.lean();
	return rows.map((r) => ({
		bubble: r.bubble === true,
		createdAt: (r.createdAt as Date | undefined)?.toISOString() ?? null,
		id: String(r._id),
		map: r.map ?? "",
		message: r.message ?? "",
		server: r.serverName ?? "",
		teamOnly: r.teamOnly === true,
	}));
}
