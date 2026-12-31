// Activity feed posts: reading and writing them. Edits are in ./post-edit,
// options in ./post-options, likes and follows in ./post-reactions, reposts in
// ./reposts, comments in ./comments.

import type { AwardCount } from "@hype/contracts/awards";
import type { PollView } from "@hype/contracts/forum";
import type { PostGuild } from "@hype/contracts/guild-social";
import { cardLinkOf } from "@hype/contracts/link-cards";
import type { NewsItem } from "@hype/contracts/news";
import {
	POST_MAX_LENGTH,
	type PostShares,
	type ReplyAudience,
	type RepostedBy,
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
import { createPoll } from "../forum/poll-store";
import { guildPostAudience } from "../guilds/post-access";
import { announcePost } from "./announce";
import { type AuthorSummary, loadAuthors, unknownAuthor } from "./authors";
import { loadAwardCounts, takesAwards } from "./award-counts";
import {
	type ContentRenderContext,
	contentText,
	loadContentRenderContext,
	renderContentHtml,
} from "./content-text";
import { claimDaily, type DailyReward } from "./daily";
import { emptyContent, SocialError } from "./errors";
import { canHighlight, highlightEnd } from "./highlight-rules";
import { assertItemsShareable } from "./item-share";
import { loadNewsItems } from "./news/serialize";
import { notifyMentions } from "./notify";
import { loadPageLinks, type PageLink } from "./page-threads";
import { ringPostBells } from "./post-bells/announce";
import type { PostLean } from "./post-fields";
import { type GuildLabel, loadPostGuilds, postGuildOf } from "./post-guilds";
import { loadPostItems, type PostItems } from "./post-items";
import { loadPostPictures } from "./post-pictures";
import {
	type NewPostOptions,
	type PostInGuestbook,
	type PostOnGuild,
	placeOf,
} from "./post-place";
import { loadPostPolls } from "./post-polls";
import { loadRefs, type Refs, refKey } from "./post-refs";
import {
	isShareable,
	loadShares,
	notifyShare,
	type ShareCounts,
	shareablePost,
} from "./post-shares";
import { loadPostTrades, type PostTrade } from "./post-trades";
import { loadQuotedPosts } from "./quoted-posts";
import { assertCanPick, replyAllowed, replyAudienceOf } from "./reply-rules";
import { describeSystemPost, type SystemDescription } from "./system-posts";
import { isModerator, type Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;

/** Posting rule "no duplicate content within a day", enforced server-side. */
export const DUPLICATE_WINDOW_MS = 86_400_000;

export interface FeedPost extends PostShares<FeedPost> {
	/** Replies wait for the author's approval (#788). */
	approveReplies: boolean;
	author: AuthorSummary | null;
	/** Its awards (#172), cheapest first. */
	awards: AwardCount[];
	/** The viewer may give it an award (#172). */
	canAward: boolean;
	canDelete: boolean;
	canEdit: boolean;
	/** The viewer may pay for its highlight now (#345). */
	canHighlight: boolean;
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
	/** Highlighted in the feed until then (#345), null when it is not. */
	highlightedUntil: string | null;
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
	/** Kind "page": the page it holds the comments of (#1636), else null. */
	page: PageLink | null;
	/** Its poll as the viewer may see it (#354), else null. */
	poll: PollView | null;
	/** Who may reply to and quote it (#788). */
	replyAudience: ReplyAudience;
	/** In a feed: it shows because this player reposted it (#789). */
	repost?: RepostedBy<AuthorSummary>;
	subscribed: boolean;
}

interface SerializeContext {
	authors: Map<string, AuthorSummary>;
	awards: Map<string, AwardCount[]>;
	/** Posts the viewer may reply to (reply-rules). */
	canReply: Set<string>;
	guilds: Map<string, GuildLabel>;
	/** Item tiles of system posts, by post id (#840). */
	items: Map<string, PostItems>;
	liked: Set<string>;
	moderator: boolean;
	news: Map<string, NewsItem>;
	/** The pages of the rows of kind "page", by row id (#1636). */
	pages: Map<string, PageLink>;
	/** Pictures behind a banner, by post id. */
	pictures: Map<string, string>;
	/** Polls, by post id (#354). */
	polls: Map<string, PollView>;
	/** Quoted posts the viewer may open, by id; null: these are the quoted posts themselves. */
	quoted: Map<string, FeedPost> | null;
	refs: Refs;
	shares: ShareCounts;
	subscribed: Set<string>;
	text: ContentRenderContext;
	/** The trades of "posted a trade" posts, by post id (#1369). */
	trades: Map<string, PostTrade[]>;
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
	// The row of a page's comments (#1636) is nobody's post.
	const isPost = p.kind !== "page";
	return {
		canAward: takesAwards(p) && Boolean(ctx.viewer) && !isOwner,
		canDelete: visible && isPost && (isOwner || inTheirs || ctx.moderator),
		canEdit: visible && isOwner && p.kind === "user",
		canHighlight: isOwner && canHighlight(p),
		canModerate: ctx.moderator,
		// Legacy: owners can't report their own posts; daily raid posts can't be
		// reported. A news post has nobody to report: players mute the bot.
		canReport:
			Boolean(ctx.viewer) &&
			!isOwner &&
			isPost &&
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

function authorOf(p: PostLean, ctx: SerializeContext) {
	if (!p.authorId) {
		return null;
	}
	const id = String(p.authorId);
	return ctx.authors.get(id) ?? unknownAuthor(id);
}

/** Reposts and quotes of the post, and the post it quotes (#789). */
function sharesOf(
	p: PostLean,
	ctx: SerializeContext,
	visible: boolean
): PostShares<FeedPost> {
	const id = String(p._id);
	return {
		canShare: visible && ctx.canReply.has(id) && isShareable(p),
		quote:
			visible && p.quotedPostId && ctx.quoted
				? { post: ctx.quoted.get(String(p.quotedPostId)) ?? null }
				: null,
		quoteCount: ctx.shares.quotes.get(id) ?? 0,
		repostCount: ctx.shares.reposts.get(id) ?? 0,
		reposted: ctx.shares.reposted.has(id),
	};
}

/** The awards of a post (#172); a removed one shows none. */
const awardsShown = (id: string, ctx: SerializeContext, visible: boolean) =>
	visible ? (ctx.awards.get(id) ?? []) : [];

function serializePost(p: PostLean, ctx: SerializeContext): FeedPost {
	const id = String(p._id);
	const author = authorOf(p, ctx);
	const key = refKey(p) ?? "";
	const visible = (p.deleted ?? 0) === DELETED.visible;
	const body = p.kind === "user" && visible ? contentText(p) : "";
	const html = body ? renderContentHtml(p, ctx.text) : "";
	return {
		...permissionsFor(p, ctx, visible),
		...sharesOf(p, ctx, visible),
		approveReplies: Boolean(p.approveReplies),
		author,
		awards: awardsShown(id, ctx, visible),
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
					picture: ctx.pictures.get(id),
					postId: id,
					trades: ctx.trades.get(id),
				})
			: null,
		guestbook: guestbookOf(p, ctx),
		guild: postGuildOf(p, ctx.guilds),
		highlightedUntil: highlightEnd(p)?.toISOString() ?? null,
		homePinned: Boolean(p.homePinnedAt),
		html,
		id,
		kind: p.kind,
		likeCount: p.likeCount ?? 0,
		liked: ctx.liked.has(id),
		linkCard: html && !p.linkCardOff ? cardLinkOf(html) : null,
		message: body,
		news: visible ? (ctx.news.get(id) ?? null) : null,
		page: ctx.pages.get(id) ?? null,
		poll: ctx.polls.get(id) ?? null,
		replyAudience: replyAudienceOf(p),
		subscribed: ctx.subscribed.has(id),
	};
}

/**
 * Serialise posts for a viewer (batch author/like/subscription lookups).
 * `inCard`: they are the quoted posts themselves, whose own quotes are not
 * opened up again.
 */
export async function serializePosts(
	posts: PostLean[],
	viewer: Viewer | null,
	inCard = false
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
		pages,
		pictures,
		polls,
		trades,
		shares,
		quoted,
		awards,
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
		loadPageLinks(posts),
		loadPostPictures(posts),
		loadPostPolls(posts, viewer?.id),
		loadPostTrades(posts),
		loadShares(posts, viewer?.id ?? null),
		inCard
			? null
			: loadQuotedPosts(posts, viewer, (docs) =>
					serializePosts(docs, viewer, true)
				),
		// The card of a quoted post does not show them.
		loadAwardCounts(inCard ? [] : ids),
	]);
	const ctx: SerializeContext = {
		authors,
		awards,
		canReply,
		guilds,
		items,
		liked: new Set(liked.map((l) => String(l.postId))),
		moderator: isModerator(asShown(viewer)),
		news,
		pages,
		pictures,
		polls,
		quoted,
		refs,
		shares,
		subscribed: new Set(subscribed.map((s) => String(s.postId))),
		text,
		trades,
		viewer,
	};
	return posts.map((p) => serializePost(p, ctx));
}

/* ---------------------------------- posts --------------------------------- */

export interface CreatePostResult {
	postId: string;
	reward: DailyReward | null;
}

/**
 * add_post.php: create a user post, auto-subscribe, daily post reward,
 * mentions. A guild-only post is announced nowhere, tells only members who
 * are mentioned, and pays no daily task; the same goes for the guestbook of a
 * private profile. A guestbook post is never announced, its owner is told by
 * ./wall. The author of a quoted post is told once, as quoted, also when the
 * text mentions them.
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
	await assertCanPick(viewer.id, options.replyAudience);
	const quoted = options.quotedPostId
		? await shareablePost(options.quotedPostId, viewer)
		: null;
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
		// The same few words may go with two quoted posts.
		quotedPostId: quoted?._id ?? null,
	}).setOptions({ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK });
	if (duplicate) {
		throw new SocialError(
			409,
			"DUPLICATE_POST",
			"No spamming: you already posted this today."
		);
	}
	const createdId = await withTransaction(async (session) => {
		const pollId = options.poll
			? await createPoll(
					options.poll,
					{
						createdAt: new Date(),
						steamId: viewer.steamId,
						userId: authorId,
					},
					session
				)
			: null;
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
					...(pollId ? { pollId } : {}),
					...(quoted ? { quotedPostId: quoted._id } : {}),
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
		await ringPostBells(post, session);
		return String(post._id);
	});
	const result = {
		postId: createdId,
		reward: on?.only ? null : await claimDaily(viewer.id, "post"),
	};
	if (!(on?.only || guestbookOfId)) {
		announcePost(createdId);
	}
	const audience = await guildPostAudience(placeOf(on));
	const toldQuoted = quoted
		? await notifyShare("quote", quoted, viewer, createdId, audience)
		: null;
	await notifyMentions({
		audience,
		authorId,
		authorName: viewer.name,
		context: "post",
		except: guestbookOfId ?? toldQuoted ?? undefined,
		postId: result.postId,
		text: content,
	});
	return result;
}

export { POST_FIELDS, type PostLean } from "./post-fields";
/** The author's menu options live in ./post-options. */
export { setPostOptions } from "./post-options";
/** Where a new post is written and what goes with it. */
export type {
	NewPostOptions,
	PostInGuestbook,
	PostOnGuild,
} from "./post-place";
/** Deleting a post (author or staff) lives in ./removal. */
export { deletePost } from "./removal";
/** The visible post, or 404 (./visible-post). */
export { getVisiblePost } from "./visible-post";
