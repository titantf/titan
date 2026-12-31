// Telling followers about new posts (#5094), the `post-bells` job
// (jobs/pkg-push.ts). The bell is `postBellAt` on the follow, so an unfollow
// or a block takes it along. Every post of an author with a bell on has one
// row (./announce.ts), which is deleted when everybody was told:
//
// - Followers are told in pages. A page of notifications and the row's cursor
//   are written in one transaction, so a run that stops half way, or two at
//   the same time, never tell anybody twice.
// - One author gives a follower at most one notification an hour, so several
//   posts in a short time do not fill the list. `postToldAt` on the follow
//   keeps the time of the last one.
// - Left out: posts from before the bell, who may not read the post, a block
//   either way, a banned author, and who heard about the post already (a
//   mention, or a quote of their own post).
import {
	DELETED,
	FollowModel,
	type mongoose,
	NotificationModel,
	PostModel,
	PostNoticeModel,
	type PostNoticeRow,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../../lib/failures";
import { bannedAmong } from "../../core/bans";
import { guildPostAudience, inAudience } from "../../guilds/post-access";
import {
	idsAfter,
	NOTICE_PAGE,
	type NoticePage,
	pageOf,
} from "../../vote-notices/subject";
import { loadAuthors } from "../authors";
import { blockedEitherWay } from "../block-checks";
import { notify, type SocialNotification, snippet } from "../notify";
import type { PostLean } from "../post-fields";

type ObjectId = mongoose.Types.ObjectId;

/** One author's new posts tell a follower at most once in this time. */
export const POST_BELL_GAP_MS = 60 * 60_000;
/** Rows looked at together. */
const ROWS = 50;

export interface PostBellStats {
	/** Notifications written. */
	told: number;
	/** Posts looked at. */
	watched: number;
}

interface Run {
	now: Date;
	signal?: AbortSignal;
	stats: PostBellStats;
}

type FoundPost = Pick<
	PostLean,
	"_id" | "authorId" | "createdAt" | "guildId" | "guildOnly" | "message"
>;

/** A post to tell followers about, as it is now. */
interface Announced {
	/** The only players who may read it; null: anyone may. */
	audience: ObjectId[] | null;
	authorId: ObjectId;
	createdAt: Date;
	postId: ObjectId;
	/** The notification, without who gets it. */
	text: Omit<SocialNotification, "recipientId">;
}

/**
 * The post as it is now; null when nobody is to hear of it: it was removed,
 * or its author is banned. PostModel leaves out replies, reposts and
 * guestbooks by itself.
 */
async function findPost(
	postId: ObjectId,
	now: Date
): Promise<Announced | null> {
	const post = await PostModel.findOne(
		{ _id: postId, deleted: DELETED.visible },
		"authorId createdAt guildId guildOnly message",
		WITH_GUILD_ONLY
	).lean<FoundPost>();
	if (!post?.authorId) {
		return null;
	}
	const { authorId } = post;
	const [audience, authors] = await Promise.all([
		guildPostAudience(post),
		loadAuthors([authorId]),
	]);
	const author = authors.get(String(authorId));
	// The SteamID of the profile too: a ban is stored under it.
	const [banned] = await bannedAmong(
		[{ steamId: author?.steamId, userId: authorId }],
		now
	);
	if (banned) {
		return null;
	}
	const name = author?.name || "A player";
	const words = snippet(post.message ?? "");
	return {
		audience,
		authorId,
		createdAt: post.createdAt,
		postId,
		text: {
			// A picture alone has no words to quote.
			message: words ? `${name} posted: "${words}"` : `${name} posted.`,
			payload: {
				href: `/activity/${String(postId)}`,
				postId: String(postId),
			},
			senderId: authorId,
			title: "New Post",
			type: "social.post",
		},
	};
}

/** The followers with the bell on, after the player `after`. */
async function followersAfter(
	authorId: ObjectId,
	after: ObjectId | null
): Promise<NoticePage> {
	const rows = await FollowModel.find(
		{
			followeeId: authorId,
			followerId: idsAfter(after),
			postBellAt: { $exists: true },
		},
		{ followerId: 1 }
	)
		.sort({ followerId: 1 })
		.limit(NOTICE_PAGE)
		.lean<{ followerId: ObjectId }[]>();
	return pageOf(rows.map((row) => row.followerId));
}

/** Who of a page may hear about the post and has not heard yet. */
async function allowed(
	userIds: ObjectId[],
	post: Announced
): Promise<ObjectId[]> {
	const [blocked, heard] = await Promise.all([
		blockedEitherWay(post.authorId, userIds),
		NotificationModel.find(
			{
				"payload.postId": String(post.postId),
				recipientId: { $in: userIds },
			},
			{ recipientId: 1 }
		).lean<{ recipientId: ObjectId }[]>(),
	]);
	const knows = new Set(heard.map((row) => String(row.recipientId)));
	return userIds.filter(
		(userId) =>
			!(blocked.has(String(userId)) || knows.has(String(userId))) &&
			inAudience(post.audience, userId)
	);
}

/** Moves the row from where this run read it; false when another run did. */
async function moveOn(
	row: PostNoticeRow,
	next: ObjectId | null,
	session: mongoose.ClientSession
): Promise<boolean> {
	const at = { _id: row._id, cursor: row.cursor };
	if (next === null) {
		const { deletedCount } = await PostNoticeModel.deleteOne(at, { session });
		return deletedCount === 1;
	}
	const { matchedCount } = await PostNoticeModel.updateOne(
		at,
		{ $set: { cursor: next } },
		{ session }
	);
	return matchedCount === 1;
}

/**
 * Tells one page and moves the row past it, both or neither. Null when the
 * row is not where this run read it: another run has it. The bell and the
 * time of the last notification are read again here, so an unfollow or
 * another post of the same author at this moment makes it start over.
 */
function tellPage(
	row: PostNoticeRow,
	post: Announced,
	{ next, userIds }: NoticePage,
	now: Date
): Promise<number | null> {
	return withTransaction(async (session) => {
		if (!(await moveOn(row, next, session))) {
			return null;
		}
		if (userIds.length === 0) {
			return 0;
		}
		const lately = new Date(now.getTime() - POST_BELL_GAP_MS);
		const follows = await FollowModel.find(
			{
				followeeId: post.authorId,
				followerId: { $in: userIds },
				postBellAt: { $lt: post.createdAt },
				postToldAt: { $not: { $gt: lately } },
			},
			{ followerId: 1 },
			{ session }
		).lean<{ _id: ObjectId; followerId: ObjectId }[]>();
		if (follows.length === 0) {
			return 0;
		}
		await FollowModel.updateMany(
			{ _id: { $in: follows.map((follow) => follow._id) } },
			{ $set: { postToldAt: now } },
			{ session }
		);
		await notify(
			follows.map(({ followerId }) => ({
				...post.text,
				recipientId: followerId,
			})),
			session
		);
		return follows.length;
	});
}

/** Tells the next page about the row's post. Null when there is no more to do. */
async function advance(
	row: PostNoticeRow,
	run: Run
): Promise<PostNoticeRow | null> {
	// Read again for each page: it may be deleted meanwhile.
	const post = await findPost(row.postId, new Date());
	if (!post) {
		await PostNoticeModel.deleteOne({ _id: row._id });
		return null;
	}
	const { next, userIds } = await followersAfter(post.authorId, row.cursor);
	const to = userIds.length > 0 ? await allowed(userIds, post) : [];
	const told = await tellPage(row, post, { next, userIds: to }, run.now);
	if (told === null) {
		return null;
	}
	run.stats.told += told;
	return next ? { ...row, cursor: next } : null;
}

/** Pages through the followers of one post, from where the last run stopped. */
async function tellAll(row: PostNoticeRow, run: Run): Promise<void> {
	let at: PostNoticeRow | null = row;
	while (at && !run.signal?.aborted) {
		// biome-ignore lint/performance/noAwaitInLoops: each page starts after the last one's cursor
		at = await advance(at, run);
	}
}

/**
 * Tell the followers with the bell on about the posts that wait. A post that
 * fails waits for the next run and does not keep back newer ones (#6139).
 */
export async function runPostBells(
	options: { now?: Date; signal?: AbortSignal } = {}
): Promise<PostBellStats> {
	const { now = new Date(), signal } = options;
	const run: Run = { now, signal, stats: { told: 0, watched: 0 } };
	const failures = new Failures();
	let after: ObjectId | null = null;
	while (!signal?.aborted) {
		// biome-ignore lint/performance/noAwaitInLoops: each page starts after the last one's rows
		const rows: PostNoticeRow[] = await PostNoticeModel.find(
			after ? { _id: { $gt: after } } : {}
		)
			.sort({ _id: 1 })
			.limit(ROWS)
			.lean<PostNoticeRow[]>();
		for (const row of rows) {
			// biome-ignore lint/performance/noAwaitInLoops: one post after the other
			await failures.run(
				{ action: "social.post_bell_failed", post: String(row.postId) },
				() => tellAll(row, run)
			);
		}
		run.stats.watched += rows.length;
		after = rows.at(-1)?._id ?? null;
		if (rows.length < ROWS) {
			break;
		}
	}
	failures.throwIfAny("posts could not be told to followers");
	return run.stats;
}
