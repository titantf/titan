// Activity feed posts: reading and writing them. Edits are in ./post-edit,
// likes and follows in ./post-reactions, comments in ./comments.

import type { PostGuild } from "@hype/contracts/guild-social";
import { cardLinkOf } from "@hype/contracts/link-cards";
import type { NewsItem } from "@hype/contracts/news";
import {
	POST_MAX_LENGTH,
	type PostOptionsBody,
	type ReplyAudience,
	type ReplyOptions,
} from "@hype/contracts/social";
import {
	DELETED,
	mongoose,
	type PostKind,
	PostLikeModel,
	PostModel,
	PostSubscriptionModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { withTransaction } from "@hype/db/lib/tx";
import { cleanText } from "../../lib/sanitize";
import { asShown } from "../../lib/staff-buttons";
import { guildPostAccess, guildPostAudience } from "../guilds/post-access";
import { announcePost } from "./announce";
import { type AuthorSummary, loadAuthors, unknownAuthor } from "./authors";
import {
	type ContentRenderContext,
	contentText,
	loadContentRenderContext,
	renderContentHtml,
} from "./content-text";
import { claimDaily, type DailyReward } from "./daily";
import {
	emptyContent,
	SocialError,
	socialForbidden,
	socialNotFound,
} from "./errors";
import { isObjectIdString } from "./ids";
import { assertItemsShareable } from "./item-share";
import { loadNewsItems } from "./news/serialize";
import { notifyMentions } from "./notify";
import { type GuildLabel, loadPostGuilds, postGuildOf } from "./post-guilds";
import { loadPostItems, type PostItems } from "./post-items";
import { loadRefs, type Refs, refKey } from "./post-refs";
import { replyAllowed, replyAudienceOf } from "./reply-rules";
import { describeSystemPost, type SystemDescription } from "./system-posts";
import { isModerator, type Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

/** Posting rule "no duplicate content within a day", enforced server-side. */
export const DUPLICATE_WINDOW_MS = 86_400_000;

export interface PostLean {
	_id: ObjectIdT;
	approveReplies?: boolean | null;
	authorId?: ObjectIdT | null;
	/** News bot of a kind "news" post (never set with `authorId`). */
	botId?: ObjectIdT | null;
	commentCount?: number;
	createdAt: Date;
	deleted?: number;
	editedAt?: Date | null;
	/** The player whose guestbook it is written in (#1552). */
	guestbookOfId?: ObjectIdT | null;
	guildId?: ObjectIdT | null;
	guildOnly?: boolean | null;
	guildPinnedAt?: Date | null;
	homePinnedAt?: Date | null;
	kind: PostKind;
	/** Imported from the legacy site (its text may still be raw). */
	legacyId?: unknown;
	legacyTextFixedAt?: Date | null;
	/** The same for a guestbook entry from before it was a post (#1552). */
	legacyWallId?: unknown;
	likeCount?: number;
	/** The author removed the link preview before posting (#237). */
	linkCardOff?: boolean | null;
	message?: string;
	payload?: unknown;
	refId?: string | null;
	replyAudience?: string | null;
}

export interface FeedPost {
	/** Replies wait for the author's approval (#788). */
	approveReplies: boolean;
	author: AuthorSummary | null;
	canDelete: boolean;
	canEdit: boolean;
	canModerate: boolean;
	/** The viewer may reply to and quote it (its reply setting, #788). */
	canReply: boolean;
	canReport: boolean;
	commentCount: number;
	createdAt: string;
	deleted: number;
	editedAt: string | null;
	event: SystemDescription | null;
	/** The player whose guestbook it is written in (#1552), else null. */
	guestbook: Pick<AuthorSummary, "name" | "steamId"> | null;
	/** The guild page it was written on (null: none, or the guild is gone). */
	guild: PostGuild | null;
	/** Pinned to the top of the home feed by staff (#811). */
	homePinned: boolean;
	/** Sanitised HTML for user posts (empty for system posts). */
	html: string;
	id: string;
	kind: PostKind;
	likeCount: number;
	liked: boolean;
	/**
	 * The link that gets a preview card under the text (#237): the first one
	 * that is not a picture, a video or a mention. Null without one, or when
	 * the author removed the preview.
	 */
	linkCard: string | null;
	/** Raw markdown (user posts only) for edit / view-source. */
	message: string;
	/** A news bot's item (kind "news", visible posts only), else null. */
	news: NewsItem | null;
	/** Who may reply to and quote it (#788). */
	replyAudience: ReplyAudience;
	subscribed: boolean;
}

const validId = isObjectIdString;

interface SerializeContext {
	authors: Map<string, AuthorSummary>;
	/** Posts the viewer may reply to (reply-rules). */
	canReply: Set<string>;
	guilds: Map<string, GuildLabel>;
	/** Item tiles of system posts, by post id (#840). */
	items: Map<string, PostItems>;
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
	// Players clean up their own guestbook (#1552).
	const inTheirs = Boolean(
		ctx.viewer && p.guestbookOfId && String(p.guestbookOfId) === ctx.viewer.id
	);
	return {
		canDelete: visible && (isOwner || inTheirs || ctx.moderator),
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

function guestbookOf(p: PostLean, ctx: SerializeContext) {
	if (!p.guestbookOfId) {
		return null;
	}
	const id = String(p.guestbookOfId);
	const { name, steamId } = ctx.authors.get(id) ?? unknownAuthor(id);
	return { name, steamId };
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
	const html = body ? renderContentHtml(p, ctx.text) : "";
	return {
		...permissionsFor(p, ctx, visible),
		approveReplies: Boolean(p.approveReplies),
		author,
		canReply: visible && ctx.canReply.has(id),
		commentCount: p.commentCount ?? 0,
		createdAt: createdIsoOf(p),
		deleted: p.deleted ?? 0,
		editedAt: p.editedAt ? p.editedAt.toISOString() : null,
		// A removed post says nothing about what it was, system posts too.
		event: visible
			? describeSystemPost(p.kind, p.payload, {
					actorName: author?.name,
					blog: ctx.refs.blogBy.get(key) ?? null,
					items: ctx.items.get(id),
					patch: ctx.refs.patchBy.get(key) ?? null,
					postId: id,
				})
			: null,
		guestbook: guestbookOf(p, ctx),
		guild: postGuildOf(p, ctx.guilds),
		homePinned: Boolean(p.homePinnedAt),
		html,
		id,
		kind: p.kind,
		likeCount: p.likeCount ?? 0,
		liked: ctx.liked.has(id),
		linkCard: html && !p.linkCardOff ? cardLinkOf(html) : null,
		message: body,
		news: visible ? (ctx.news.get(id) ?? null) : null,
		replyAudience: replyAudienceOf(p),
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
	const [
		authors,
		guilds,
		liked,
		subscribed,
		refs,
		items,
		news,
		text,
		canReply,
	] = await Promise.all([
		loadAuthors(posts.flatMap((p) => [p.authorId, p.guestbookOfId])),
		loadPostGuilds(posts),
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
		loadPostItems(posts),
		loadNewsItems(posts),
		loadContentRenderContext(
			posts.filter(
				(p) => p.kind === "user" && (p.deleted ?? 0) === DELETED.visible
			)
		),
		replyAllowed(posts, viewer?.id ?? null),
	]);
	const ctx: SerializeContext = {
		authors,
		canReply,
		guilds,
		items,
		liked: new Set(liked.map((l) => String(l.postId))),
		moderator: isModerator(asShown(viewer)),
		news,
		refs,
		subscribed: new Set(subscribed.map((s) => String(s.postId))),
		text,
		viewer,
	};
	return posts.map((p) => serializePost(p, ctx));
}

export const POST_FIELDS =
	"guestbookOfId guildId guildOnly guildPinnedAt homePinnedAt authorId botId kind message payload refId deleted createdAt editedAt likeCount commentCount legacyId legacyTextFixedAt legacyWallId approveReplies replyAudience linkCardOff";

/* ---------------------------------- posts --------------------------------- */

/**
 * Visible post or 404. A guild-only post is there for its members and staff
 * only; `need: "write"` (like, comment, follow) is for the members alone. One
 * in the guestbook of a private profile is there for the owner and staff.
 */
export async function getVisiblePost(
	postId: string,
	viewer: Pick<Viewer, "id" | "role"> | null,
	need: "read" | "write" = "read"
) {
	if (!validId(postId)) {
		throw socialNotFound("Post not found");
	}
	const post = await PostModel.findOne(
		{ _id: postId, deleted: DELETED.visible },
		null,
		{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK }
	).lean();
	const access = post ? await guildPostAccess(post, viewer) : "none";
	if (!post || access === "none") {
		throw socialNotFound("Post not found");
	}
	if (need === "write" && access === "read") {
		throw socialForbidden("Only members of the guild can answer this post");
	}
	return post;
}

export interface CreatePostResult {
	postId: string;
	reward: DailyReward | null;
}

/** The guild page a post is written on (the caller checked the membership). */
export interface PostOnGuild {
	guildId: ObjectIdT;
	/** Only its members may read it. */
	only: boolean;
}

/** The guestbook a post is written in (#1552; the caller checked the profile). */
export interface PostInGuestbook {
	/** Whose guestbook. */
	guestbookOfId: ObjectIdT;
	/** The profile is private: only its owner and staff read it. */
	only: boolean;
}

/**
 * Who may reply and whether replies wait for approval (#788); `linkCard`
 * false: the author removed the link preview (#237).
 */
export type NewPostOptions = ReplyOptions & { linkCard?: boolean };

/** The fields of the row that say where it was written. */
function placeOf(on: PostOnGuild | PostInGuestbook | undefined) {
	if (!on) {
		return {};
	}
	return "guildId" in on
		? { guildId: on.guildId, ...(on.only ? { guildOnly: true } : {}) }
		: { guestbookOfId: on.guestbookOfId };
}

/**
 * add_post.php: create a user post, auto-subscribe, daily post reward,
 * mentions. A guild-only post is announced nowhere, tells only members who
 * are mentioned, and pays no daily task; the same goes for the guestbook of a
 * private profile. A guestbook post is never announced, its owner is told by
 * ./wall.
 */
export async function createPost(
	viewer: Viewer & { steamId: string },
	rawContent: string,
	on?: PostOnGuild | PostInGuestbook,
	options: NewPostOptions = {}
): Promise<CreatePostResult> {
	const content = cleanText(rawContent, POST_MAX_LENGTH);
	if (!content) {
		throw emptyContent();
	}
	await assertItemsShareable(viewer.id, content);
	const authorId = new ObjectId(viewer.id);
	const guestbookOfId =
		on && "guestbookOfId" in on ? on.guestbookOfId : undefined;
	const duplicate = await PostModel.exists({
		authorId,
		createdAt: { $gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
		deleted: DELETED.visible,
		// The same words may go into two guestbooks, not twice into one.
		guestbookOfId: guestbookOfId ?? null,
		kind: "user",
		message: content,
	}).setOptions({ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK });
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
					...placeOf(on),
					...(options.replyAudience && options.replyAudience !== "anyone"
						? { replyAudience: options.replyAudience }
						: {}),
					...(options.approveReplies ? { approveReplies: true } : {}),
					...(options.linkCard === false ? { linkCardOff: true } : {}),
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
		reward: on?.only ? null : await claimDaily(viewer.id, "post"),
	};
	if (!(on?.only || guestbookOfId)) {
		announcePost(createdId);
	}
	await notifyMentions({
		audience: await guildPostAudience(placeOf(on)),
		authorId,
		authorName: viewer.name,
		context: "post",
		except: guestbookOfId,
		postId: result.postId,
		text: content,
	});
	return result;
}

/**
 * The author changes a post's options from its menu (#788): who may reply
 * and quote, whether replies wait for approval, and, for a post on a guild
 * page, whether only the guild's members read it. A setting back at its
 * default is left out of the row, as on a new post.
 */
export async function setPostOptions(
	viewer: Viewer,
	postId: string,
	options: PostOptionsBody
): Promise<void> {
	const post = await getVisiblePost(postId, viewer, "write");
	if (post.kind !== "user" || String(post.authorId) !== viewer.id) {
		throw socialForbidden("Only the author can change this post's options");
	}
	if (options.guildOnly !== undefined) {
		const member =
			post.guildId &&
			(await guildPostAccess(
				{ guildId: post.guildId, guildOnly: true },
				viewer
			)) === "write";
		if (!member) {
			throw new SocialError(
				400,
				"NOT_GUILD_POST",
				"Only a member's post on a guild page can be kept to the guild"
			);
		}
	}
	const set: Record<string, unknown> = { updatedAt: new Date() };
	const unset: Record<string, ""> = {};
	const put = (key: string, value: unknown) => {
		if (value) {
			set[key] = value;
		} else {
			unset[key] = "";
		}
	};
	if (options.replyAudience !== undefined) {
		put(
			"replyAudience",
			options.replyAudience === "anyone" ? null : options.replyAudience
		);
	}
	if (options.approveReplies !== undefined) {
		put("approveReplies", options.approveReplies);
	}
	if (options.guildOnly !== undefined) {
		put("guildOnly", options.guildOnly);
	}
	await PostModel.updateOne(
		{ _id: post._id },
		Object.keys(unset).length > 0 ? { $set: set, $unset: unset } : { $set: set }
	);
}

/** Deleting a post (author or staff) lives in ./removal. */
export { deletePost } from "./removal";
