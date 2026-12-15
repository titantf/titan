// Activity feed posts, comments, likes and subscriptions.

import type { NewsItem } from "@hype/contracts/news";
import { POST_MAX_LENGTH } from "@hype/contracts/social";
import {
	DELETED,
	mongoose,
	NotificationModel,
	type PostKind,
	PostLikeModel,
	PostModel,
	PostSubscriptionModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { withTransaction } from "@hype/db/lib/tx";
import { cleanText } from "../../lib/sanitize";
import { absoluteSiteUrl } from "../../lib/site";
import { relayActivity } from "./announce";
import { type AuthorSummary, loadAuthors, unknownAuthor } from "./authors";
import {
	type ContentRenderContext,
	contentText,
	loadContentRenderContext,
	renderContentHtml,
} from "./content-text";
import { claimDaily, type DailyReward } from "./daily";
import { emptyContent, SocialError, socialNotFound } from "./errors";
import { isObjectIdString } from "./ids";
import { loadNewsItems } from "./news/serialize";
import { notify, notifyMentions } from "./notify";
import { loadRefs, type Refs, refKey } from "./post-refs";
import { describeSystemPost, type SystemDescription } from "./system-posts";
import { isModerator, type Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

/** Max subscribers notified per comment (legacy fan-out was unbounded). */
export const MAX_SUBSCRIBER_FANOUT = 500;
/** Posting rule "no duplicate content within a day", enforced server-side. */
export const DUPLICATE_WINDOW_MS = 86_400_000;
/** Don't re-send "New Like" for the same (liker, target) within this window (anti like/unlike spam). */
export const LIKE_NOTIFY_WINDOW_MS = 86_400_000;

export interface PostLean {
	_id: ObjectIdT;
	authorId?: ObjectIdT | null;
	/** News bot of a kind "news" post (never set with `authorId`). */
	botId?: ObjectIdT | null;
	commentCount?: number;
	createdAt: Date;
	deleted?: number;
	editedAt?: Date | null;
	kind: PostKind;
	/** Imported from the legacy site (its text may still be raw). */
	legacyId?: unknown;
	legacyTextFixedAt?: Date | null;
	likeCount?: number;
	message?: string;
	payload?: unknown;
	refId?: string | null;
}

export interface FeedPost {
	author: AuthorSummary | null;
	canDelete: boolean;
	canEdit: boolean;
	canModerate: boolean;
	canReport: boolean;
	commentCount: number;
	createdAt: string;
	deleted: number;
	editedAt: string | null;
	event: SystemDescription | null;
	/** Sanitised HTML for user posts (empty for system posts). */
	html: string;
	id: string;
	kind: PostKind;
	likeCount: number;
	liked: boolean;
	/** Raw markdown (user posts only) for edit / view-source. */
	message: string;
	/** A news bot's item (kind "news", visible posts only), else null. */
	news: NewsItem | null;
	subscribed: boolean;
}

const validId = isObjectIdString;

interface SerializeContext {
	authors: Map<string, AuthorSummary>;
	liked: Set<string>;
	moderator: boolean;
	news: Map<string, NewsItem>;
	refs: Refs;
	subscribed: Set<string>;
	text: ContentRenderContext;
	viewer: Viewer | null;
}

function permissionsFor(p: PostLean, ctx: SerializeContext, visible: boolean) {
	const isOwner = Boolean(
		ctx.viewer && p.authorId && String(p.authorId) === ctx.viewer.id
	);
	return {
		canDelete: visible && (isOwner || ctx.moderator),
		canEdit: visible && isOwner && p.kind === "user",
		canModerate: ctx.moderator,
		// Legacy: owners can't report their own posts; daily raid posts can't be
		// reported. A news post has nobody to report: players mute the bot.
		canReport:
			Boolean(ctx.viewer) &&
			!isOwner &&
			p.kind !== "daily_raid" &&
			p.kind !== "news",
	};
}

function serializePost(p: PostLean, ctx: SerializeContext): FeedPost {
	const id = String(p._id);
	const authorId = p.authorId ? String(p.authorId) : null;
	const author = authorId
		? (ctx.authors.get(authorId) ?? unknownAuthor(authorId))
		: null;
	const key = refKey(p) ?? "";
	const visible = (p.deleted ?? 0) === DELETED.visible;
	const body = p.kind === "user" && visible ? contentText(p) : "";
	return {
		...permissionsFor(p, ctx, visible),
		author,
		commentCount: p.commentCount ?? 0,
		createdAt: createdIsoOf(p),
		deleted: p.deleted ?? 0,
		editedAt: p.editedAt ? p.editedAt.toISOString() : null,
		event: describeSystemPost(p.kind, p.payload, {
			actorName: author?.name,
			blog: ctx.refs.blogBy.get(key) ?? null,
			patch: ctx.refs.patchBy.get(key) ?? null,
			postId: id,
		}),
		html: body ? renderContentHtml(p, ctx.text) : "",
		id,
		kind: p.kind,
		likeCount: p.likeCount ?? 0,
		liked: ctx.liked.has(id),
		message: body,
		news: visible ? (ctx.news.get(id) ?? null) : null,
		subscribed: ctx.subscribed.has(id),
	};
}

/** Serialise posts for a viewer (batch author/like/subscription lookups). */
export async function serializePosts(
	posts: PostLean[],
	viewer: Viewer | null
): Promise<FeedPost[]> {
	if (posts.length === 0) {
		return [];
	}
	const ids = posts.map((p) => p._id);
	const viewerId = viewer ? new ObjectId(viewer.id) : null;
	const [authors, liked, subscribed, refs, news, text] = await Promise.all([
		loadAuthors(posts.map((p) => p.authorId)),
		viewerId
			? PostLikeModel.find({ postId: { $in: ids }, userId: viewerId })
					.select("postId")
					.lean()
			: Promise.resolve([]),
		viewerId
			? PostSubscriptionModel.find({ postId: { $in: ids }, userId: viewerId })
					.select("postId")
					.lean()
			: Promise.resolve([]),
		loadRefs(posts),
		loadNewsItems(posts),
		loadContentRenderContext(
			posts.filter(
				(p) => p.kind === "user" && (p.deleted ?? 0) === DELETED.visible
			)
		),
	]);
	const ctx: SerializeContext = {
		authors,
		liked: new Set(liked.map((l) => String(l.postId))),
		moderator: isModerator(viewer),
		news,
		refs,
		subscribed: new Set(subscribed.map((s) => String(s.postId))),
		text,
		viewer,
	};
	return posts.map((p) => serializePost(p, ctx));
}

export const POST_FIELDS =
	"authorId botId kind message payload refId deleted createdAt editedAt likeCount commentCount legacyId legacyTextFixedAt";

/* ---------------------------------- posts --------------------------------- */

/** Visible post or 404. */
export async function getVisiblePost(postId: string) {
	if (!validId(postId)) {
		throw socialNotFound("Post not found");
	}
	const post = await PostModel.findOne({
		_id: postId,
		deleted: DELETED.visible,
	}).lean();
	if (!post) {
		throw socialNotFound("Post not found");
	}
	return post;
}

export interface CreatePostResult {
	postId: string;
	reward: DailyReward | null;
}

/** add_post.php: create a user post, auto-subscribe, daily post reward, mentions. */
export async function createPost(
	viewer: Viewer & { steamId: string },
	rawContent: string
): Promise<CreatePostResult> {
	const content = cleanText(rawContent, POST_MAX_LENGTH);
	if (!content) {
		throw emptyContent();
	}
	const authorId = new ObjectId(viewer.id);
	const duplicate = await PostModel.exists({
		authorId,
		createdAt: { $gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
		deleted: DELETED.visible,
		kind: "user",
		message: content,
	});
	if (duplicate) {
		throw new SocialError(
			409,
			"DUPLICATE_POST",
			"No spamming: you already posted this today."
		);
	}
	const createdId = await withTransaction(async (session) => {
		const [post] = await PostModel.create(
			[
				{
					authorId,
					authorSteamId: viewer.steamId,
					kind: "user",
					message: content,
				},
			],
			{ session }
		);
		if (!post) {
			throw new Error("Post not created");
		}
		await PostSubscriptionModel.create(
			[{ postId: post._id, steamId: viewer.steamId, userId: authorId }],
			{ session }
		);
		return String(post._id);
	});
	const result = {
		postId: createdId,
		reward: await claimDaily(viewer.id, "post"),
	};
	// Legacy add_post.php relayed the link only: user text never reaches the
	// community channel under the site webhook's identity.
	relayActivity(`New Post ${absoluteSiteUrl(`/activity/${createdId}`)}`);
	await notifyMentions({
		authorId,
		authorName: viewer.name,
		context: "post",
		postId: result.postId,
		text: content,
	});
	return result;
}

/** posts.php submit_edits: owner edits a user post. */
export async function editPost(
	viewer: Viewer,
	postId: string,
	rawContent: string
): Promise<void> {
	const content = cleanText(rawContent, POST_MAX_LENGTH).replaceAll("\r", "");
	if (!content) {
		throw emptyContent();
	}
	if (!validId(postId)) {
		throw socialNotFound("Post not found");
	}
	const res = await PostModel.updateOne(
		{
			_id: postId,
			authorId: new ObjectId(viewer.id),
			deleted: DELETED.visible,
			kind: "user",
		},
		{
			$set: {
				editedAt: new Date(),
				// the edited text is clean even when the post came from the legacy site
				legacyTextFixedAt: new Date(),
				message: content,
				updatedAt: new Date(),
			},
		}
	);
	if (res.matchedCount === 0) {
		throw socialNotFound("Post not found");
	}
}

/** Deleting a post (author or staff) lives in ./removal. */
export { deletePost } from "./removal";

/** Retry once on a duplicate-key race (unique (target,user) indexes). */
export async function retryOnDuplicate<T>(fn: () => Promise<T>): Promise<T> {
	try {
		return await fn();
	} catch (error) {
		if ((error as { code?: number }).code === 11_000) {
			return fn();
		}
		throw error;
	}
}

export async function recentlyNotified(
	recipientId: ObjectIdT,
	senderId: ObjectIdT,
	type: string,
	targetId: string
) {
	return Boolean(
		await NotificationModel.exists({
			createdAt: { $gte: new Date(Date.now() - LIKE_NOTIFY_WINDOW_MS) },
			"payload.targetId": targetId,
			recipientId,
			senderId,
			type,
		})
	);
}

export interface LikeResult {
	likeCount: number;
	liked: boolean;
	reward: DailyReward | null;
}

/**
 * like_post.php as an idempotent set: `liked=true` adds the like (no-op if it
 * exists), `false` removes it. Counter maintained in the same transaction.
 */
export async function setPostLike(
	viewer: Viewer & { steamId: string },
	postId: string,
	liked: boolean
): Promise<LikeResult> {
	const post = await getVisiblePost(postId);
	const userId = new ObjectId(viewer.id);
	const { changed, likeCount } = await retryOnDuplicate(() =>
		withTransaction(async (session) => {
			const existing = await PostLikeModel.findOne({ postId: post._id, userId })
				.session(session)
				.lean();
			if (liked === Boolean(existing)) {
				const current = await PostModel.findById(post._id)
					.session(session)
					.select("likeCount")
					.lean();
				return { changed: false, likeCount: current?.likeCount ?? 0 };
			}
			if (liked) {
				await PostLikeModel.create(
					[{ postId: post._id, steamId: viewer.steamId, userId }],
					{ session }
				);
			} else {
				await PostLikeModel.deleteOne({ postId: post._id, userId }).session(
					session
				);
			}
			const updated = await PostModel.findOneAndUpdate(
				{ _id: post._id },
				{ $inc: { likeCount: liked ? 1 : -1 } },
				{ returnDocument: "after", session }
			)
				.select("likeCount")
				.lean();
			return { changed: true, likeCount: updated?.likeCount ?? 0 };
		})
	);
	let reward: DailyReward | null = null;
	if (changed && liked) {
		if (
			post.authorId &&
			String(post.authorId) !== viewer.id &&
			!(await recentlyNotified(post.authorId, userId, "social.like", postId))
		) {
			await notify([
				{
					message: `${viewer.name} liked your post.`,
					payload: { href: `/activity/${postId}`, postId, targetId: postId },
					recipientId: post.authorId,
					senderId: userId,
					title: "New Like",
					type: "social.like",
				},
			]);
		}
		// Nobody wrote a news post: liking one pays no daily task.
		if (post.kind !== "news") {
			reward = await claimDaily(viewer.id, "like");
		}
	}
	return { likeCount, liked, reward };
}

/** subscribe_post.php as an idempotent set. */
export async function setPostSubscription(
	viewer: Viewer & { steamId: string },
	postId: string,
	subscribed: boolean
): Promise<boolean> {
	const post = await getVisiblePost(postId);
	const userId = new ObjectId(viewer.id);
	if (subscribed) {
		await PostSubscriptionModel.updateOne(
			{ postId: post._id, userId },
			{
				$setOnInsert: {
					createdAt: new Date(),
					postId: post._id,
					steamId: viewer.steamId,
					userId,
				},
			},
			{ upsert: true }
		).catch((error: { code?: number }) => {
			if (error.code !== 11_000) {
				throw error;
			}
		});
	} else {
		await PostSubscriptionModel.deleteOne({ postId: post._id, userId });
	}
	return subscribed;
}
