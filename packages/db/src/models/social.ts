// Work package: social
//
// Activity feed (posts, comments, likes, subscriptions) and profile wall
// comments; the blog and the patch notes are in ./social-news. Legacy tables:
// comment, comment_likes, post, post_likes, post_subscribed, profile_comment.
//
// Conventions: every legacy Steam3 `steamid` column becomes an ObjectId ref to
// `User` plus a denormalised SteamID64 string (`*SteamId`) for display/lookup.
// Legacy unix timestamps become `Date`s. Like/comment counters are
// denormalised on the parent and maintained transactionally by the social
// services (legacy computed them with COUNT(*) subqueries).
import { COMMENT_PAGE_TYPES } from "@hype/contracts/comment-pages";
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import {
	hideRestrictedPosts,
	onlyGuestbook,
	onlyReplies,
} from "./social-post-visibility";

const { ObjectId, Mixed } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* Post kinds — legacy `post.type` INT enum (index = legacy value).            */
/* -------------------------------------------------------------------------- */
export const POST_KINDS = [
	"user", // 0  user text post (markdown)
	"lfg", // 1  LFG party: 'title////description////players////party_id'
	"daily_raid", // 2  daily raid started (message = gamemode)
	"safe_new", // 3  new break-the-safe safe
	"safe_unlocked", // 4  safe unlocked (message = breakthesafe.id)
	"safe_exploded", // 5  safe exploded (message = safe id)
	"safe_status", // 6  'safeId////pot////attempts'
	"lottery_status", // 7  'lotteryId////sum////tickets'
	"lottery_winner", // 8  'winner|0////sum////lotteryId////ticket'
	"blog", // 9  blog published (message = blog.id)
	"patch", // 10 patch note (message = patch.id)
	"giveaway", // 11 new giveaway (message = giveaway.id)
	"marriage", // 12 'accepterSteamid,proposerSteamid'
	"mystery_box", // 13 mystery box created (message = mysterybox.id)
	"plus_donation", // 14 'amountSGD,months'
	"lottery_contribution", // 15 'itemCount,valueSGD'
	"community_challenge_started", // 16 message = challenge_community_inventory.id
	"community_challenge_completed", // 17 same
	"community_challenge_overtime", // (new, #1970) the goal is met, the week goes on: `payload` name, points
	"news", // (new) a news bot's post: `botId` set, no author, item in `payload` (./news.ts)
	"guild_founded", // (new) a player founded a guild: refId = the guild, name and tag in `payload`
	"season_top", // (new) a season was paid: refId = the season number, its top 3 in `payload`
	"secret_santa", // (new) Secret Santa opened: refId = the year, `payload.year`
	// (new, #755) a player's big moments (services/social/moment-events):
	"rebirth", // from, to, chests, boost
	"level_up", // a level milestone and the rebirths before it
	"battlepass_done", // the last level of a battle pass: its name and slug
	"achievement", // lifetime goals reached and the flair they unlock
	"title_won", // titles of the day and regions won
	"rare_drop", // rare items found or unboxed
	"guild_joined", // refId = the guild, name and tag in `payload`
	"guild_owner", // the guild was handed over: same payload
	"coinflip_win", // big coinflips won: the last number, value and count
	"jackpot_win", // big jackpots won: the last round, value and count
	"page", // (new, #1636) no post: holds the comments of a page (`pageType`, `pageId`)
	"unusual_drop", // Unusual items found or unboxed, with their effects
	"weapon_kept", // weapons of giant robots and Legends kept
	"season_place", // finished a season in the top 3: refId = the season number
	"contract_done", // class contracts finished: their names in `payload.things`
	"pack_done", // whole challenge packs finished: the same payload from here on
	"flair_unlocked", // flair earned in a season or the advent calendar
	"big_purchase", // a large purchase, never what was paid
	"trade_posted", // trade posts put up: their items
	"trade_sold", // trade posts traded
	"thread_new", // forum threads started
	"loadout_shared", // TF2 loadouts made public
	"workshop_accepted", // workshop items accepted
	"vote_accepted", // votes accepted
	"guild_renamed", // (new, #755) refId = the guild, new name and tag in `payload`
	"legend_defeated", // (new, #163) the server's Legend fell, and who struck last
	// (new, #1739) more moments of a player, and a guild's finished contracts
	"mission_done",
	"playtime",
	"climb_best",
	"community_place",
	"advent_done",
	"santa_opened",
	"card_set_done",
	"item_crafted",
	"reputation",
	"bounty_head",
	"screenshot_shared",
	"collection_done",
	"birthday",
	"anniversary",
	"guild_contract", // refId = the guild
	"medal_earned", // (new, #769) medals earned: their copies in `payload.things`
	"tournament_top", // (new, #108) a tournament ended: refId = the tournament, its top 3 in `payload`
] as const;
export type PostKind = (typeof POST_KINDS)[number];

/** Legacy `post.type` → kind. */
export const postKindFromLegacy = (type: number): PostKind =>
	POST_KINDS[type] ?? "user";

/** `deleted` values (legacy `post.deleted` / `comment.deleted`). */
export const DELETED = { admin: 2, author: 1, visible: 0 } as const;
export type DeletedState = (typeof DELETED)[keyof typeof DELETED];

/**
 * Staff console order "recently removed" (`{ deletedAt: -1, _id: -1 }`): only
 * removed rows are in the index. Queries must filter `deleted: { $gt: 0 }`.
 * A fresh object per schema: mongoose keeps the options it is given.
 */
const removedOnly = () => ({
	partialFilterExpression: { deleted: { $gt: 0 } },
});

/* -------------------------------------------------------------------------- */
/* Post — legacy `post` (activity feed).                                       */
/* -------------------------------------------------------------------------- */
const postSchema = new Schema(
	{
		...legacyField, // id
		/** (new, #6345) Others may react to it and its comments. Left out: no. */
		allowReactions: { type: Boolean },
		/** (new, #788) Replies wait for the author's approval. Left out: no. */
		approveReplies: { type: Boolean },
		/** Author; undefined for system posts (legacy steamid '0'). */
		authorId: { ref: "User", type: ObjectId }, // steamid
		authorSteamId: { type: String }, // steamid (Steam3 → SteamID64)
		/** (new) News bot that posted it (kind "news"); never set together with `authorId`. */
		botId: { ref: "NewsBot", type: ObjectId },
		commentCount: { default: 0, min: 0, type: Number }, // COUNT(comment WHERE deleted = 0)
		createdAt: { default: Date.now, type: Date }, // date
		deleted: { default: 0, enum: [0, 1, 2], type: Number }, // deleted (0 visible, 1 author, 2 admin)
		deletedAt: { type: Date },
		deletedById: { ref: "User", type: ObjectId },
		/** Why staff removed it (deleted = 2, staff console; new). */
		deletedReason: { type: String },
		editedAt: { type: Date },
		/**
		 * (new, #1552) The player whose profile it is written on (their
		 * guestbook). Never changed. Every read leaves these out unless it
		 * passes WITH_GUESTBOOK (./social-post-visibility).
		 */
		guestbookOfId: { ref: "User", type: ObjectId },
		/** (new) The guild whose page a member wrote it on (services/guilds/posts). */
		guildId: { ref: "Guild", type: ObjectId },
		/**
		 * (new) true: only members of `guildId` and staff may read it. Never
		 * false (left out instead) and never changed. Every read leaves these
		 * out unless it passes WITH_GUILD_ONLY (./social-post-visibility).
		 */
		guildOnly: { type: Boolean },
		/** (new) Pinned on the guild page since then; one post per guild. */
		guildPinnedAt: { type: Date },
		/**
		 * (new, #345) The highlight its author paid for lasts until then. Staff
		 * can take it away, and the post can't be highlighted again after that.
		 */
		highlightedUntil: { type: Date },
		highlightRemovedAt: { type: Date },
		highlightRemovedById: { ref: "User", type: ObjectId },
		/** (new, #811) Pinned to the top of the home feed by staff since then. */
		homePinnedAt: { type: Date },
		homePinnedById: { ref: "User", type: ObjectId },
		/** (new, #1416) A reply: the reply or comment it answers, at any depth. */
		inReplyToId: { ref: "Post", type: ObjectId },
		kind: { default: "user", enum: POST_KINDS, type: String }, // type
		/** (new, #1416) A moved comment's legacy `comment.id` (`legacyId` is a post's). */
		legacyCommentId: { type: Mixed },
		/** (new) `message` holds clean text, not the raw legacy import (lib/legacy-content). */
		legacyTextFixedAt: { type: Date },
		/** (new, #1552) A moved guestbook entry's legacy `profile_comment.id`. */
		legacyWallId: { type: Mixed },
		likeCount: { default: 0, min: 0, type: Number }, // COUNT(post_likes)
		/** (new, #237) The author removed the link preview before posting. Left out: shown. */
		linkCardOff: { type: Boolean },
		/** Set by the temperature-of-love job once this post's likes were rewarded. */
		loveRewardedAt: { type: Date },
		/** Markdown for user posts; raw legacy payload for system posts. */
		message: { default: "", type: String }, // message
		/**
		 * (new, #1636) Kind "page" only: whose comments the row holds, one row
		 * per page (services/social/page-threads). Never changed. Every read
		 * leaves these out unless it passes WITH_PAGE_THREADS.
		 */
		pageId: { type: String },
		pageType: { enum: COMMENT_PAGE_TYPES, type: String },
		/** Structured payload for system posts (parsed legacy message or set by the emitting package). */
		payload: { type: Mixed },
		/** (new, #354) The poll under its text (./forum). Never changed. */
		pollId: { ref: "Poll", type: ObjectId },
		/**
		 * (new, #1416) Set on a reply only: the feed post its conversation is
		 * under. Every read leaves replies out unless it passes WITH_REPLIES.
		 */
		postId: { ref: "Post", type: ObjectId },
		/** (new, #789) A quote post: the post shown as a card under its text. */
		quotedPostId: { ref: "Post", type: ObjectId },
		/** (new, #6345) Reactions on it, all kinds together. Left out: none. */
		reactionCount: { min: 0, type: Number },
		/** Referenced document for system posts, e.g. ("BlogPost", id). */
		refId: { type: String },
		refType: { type: String },
		/**
		 * (new, #788) Who may reply and quote: "followers" (of the author),
		 * "following" (profiles the author follows), "friends" (both ways),
		 * "guild" (the author's, #1752), "mentioned" (in the post).
		 * Left out: anyone.
		 */
		replyAudience: {
			enum: ["followers", "following", "friends", "guild", "mentioned"],
			type: String,
		},
		/** (new, #1416) A reply below a comment: the top-level comment above it. */
		replyToId: { ref: "Post", type: ObjectId },
		/**
		 * (new, #789) A repost: no text of its own, the feeds show this post.
		 * One row per player and post (services/social/reposts). Every read
		 * leaves these out unless it passes WITH_REPOSTS.
		 */
		repostOfId: { ref: "Post", type: ObjectId },
		updatedAt: { default: Date.now, type: Date },
	},
	{ collection: "social_posts", versionKey: false }
);
postSchema.plugin(legacyPlugin);
postSchema.index({ deleted: 1, createdAt: -1, _id: -1 });
postSchema.index({ authorId: 1, deleted: 1, createdAt: -1, _id: -1 });
postSchema.index({ kind: 1, refId: 1 });
/** News scope of the feed and a bot's profile (kind "news"). */
postSchema.index({ kind: 1, deleted: 1, createdAt: -1, _id: -1 });
postSchema.index(
	{ botId: 1, deleted: 1, createdAt: -1, _id: -1 },
	{ partialFilterExpression: { botId: { $exists: true } } }
);
postSchema.index({ createdAt: -1 });
// Staff console orders: most liked, most comments, recently removed.
postSchema.index({ deleted: 1, likeCount: -1, _id: -1 });
postSchema.index({ deleted: 1, commentCount: -1, _id: -1 });
postSchema.index({ deletedAt: -1, _id: -1 }, removedOnly());
// Navbar search (Activity): phrase `$text` instead of an unanchored regex scan.
postSchema.index(
	{ message: "text" },
	{ default_language: "none", name: "social_post_search" }
);
/** Exactly-once mirror of public Activity rows into the feed (services/social/activity-bridge). */
postSchema.index(
	{ refType: 1, refId: 1 },
	{ partialFilterExpression: { refType: "Activity" }, unique: true }
);

/** A post's replies, oldest first (#1416). */
postSchema.index(
	{ postId: 1, deleted: 1, createdAt: 1, _id: 1 },
	{ partialFilterExpression: { postId: { $exists: true } } }
);
/** The direct replies of a reply, oldest first (#1416). */
postSchema.index(
	{ inReplyToId: 1, deleted: 1, createdAt: 1, _id: 1 },
	{ partialFilterExpression: { inReplyToId: { $exists: true } } }
);

/** Staff pins on the home feed (#811), newest pin first. */
postSchema.index(
	{ homePinnedAt: -1 },
	{ partialFilterExpression: { homePinnedAt: { $exists: true } } }
);
/** A post's reposts and quotes (#789): its counts and the viewer's own repost. */
postSchema.index(
	{ repostOfId: 1, authorId: 1 },
	{ partialFilterExpression: { repostOfId: { $exists: true } } }
);
postSchema.index(
	{ quotedPostId: 1, deleted: 1 },
	{ partialFilterExpression: { quotedPostId: { $exists: true } } }
);
/** A guild page's posts, newest first (posts written on a guild page only). */
postSchema.index(
	{ guildId: 1, deleted: 1, createdAt: -1, _id: -1 },
	{ partialFilterExpression: { guildId: { $exists: true } } }
);
/** One row per page with comments (#1636). */
postSchema.index(
	{ pageType: 1, pageId: 1 },
	{ partialFilterExpression: { pageType: { $exists: true } }, unique: true }
);
/** A player's guestbook, newest first (#1552). */
postSchema.index(
	{ guestbookOfId: 1, deleted: 1, createdAt: -1, _id: -1 },
	{ partialFilterExpression: { guestbookOfId: { $exists: true } } }
);

const guestbookSchema = postSchema.clone();
guestbookSchema.path("authorId").required(true);
guestbookSchema.path("guestbookOfId").required(true);
onlyGuestbook(guestbookSchema);
const replySchema = postSchema.clone();
replySchema.path("authorId").required(true);
replySchema.path("postId").required(true);
onlyReplies(replySchema);
hideRestrictedPosts(postSchema);

export const PostModel = defineModel("Post", postSchema);
/**
 * The replies among the posts (#1416): the comments under a feed post and the
 * replies to them, at any depth. Same collection and fields as PostModel, so
 * a reply's likes are post likes and its `commentCount` its direct replies.
 */
export const ReplyModel = defineModel("Reply", replySchema);
/**
 * The guestbook posts among the posts (#1552): what players wrote on each
 * other's profiles. Same collection and fields as PostModel.
 */
export const GuestbookPostModel = defineModel("GuestbookPost", guestbookSchema);
export type Post = InferSchemaType<typeof postSchema>;

/* -------------------------------------------------------------------------- */
/* PostLike — legacy `post_likes`.                                             */
/* -------------------------------------------------------------------------- */
const postLikeSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		postId: { ref: "Post", required: true, type: ObjectId }, // post_id
		steamId: { type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId }, // steamid
	},
	{ collection: "social_post_likes", versionKey: false }
);
postLikeSchema.plugin(legacyPlugin);
postLikeSchema.index({ postId: 1, userId: 1 }, { unique: true });
postLikeSchema.index({ postId: 1, createdAt: -1 });
postLikeSchema.index({ userId: 1 });

export const PostLikeModel = defineModel("PostLike", postLikeSchema);
export type PostLike = InferSchemaType<typeof postLikeSchema>;

/* -------------------------------------------------------------------------- */
/* PostSubscription — legacy `post_subscribed` (notification subscriptions).   */
/* -------------------------------------------------------------------------- */
const postSubscriptionSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		postId: { ref: "Post", required: true, type: ObjectId }, // post_id
		steamId: { type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId }, // steamid
	},
	{ collection: "social_post_subscriptions", versionKey: false }
);
postSubscriptionSchema.plugin(legacyPlugin);
postSubscriptionSchema.index({ postId: 1, userId: 1 }, { unique: true });
postSubscriptionSchema.index({ userId: 1 });

export const PostSubscriptionModel = defineModel(
	"PostSubscription",
	postSubscriptionSchema
);
export type PostSubscription = InferSchemaType<typeof postSubscriptionSchema>;

/* -------------------------------------------------------------------------- */
/* Comment — legacy `comment` (comments on feed posts).                        */
/* -------------------------------------------------------------------------- */
const commentSchema = new Schema(
	{
		...legacyField, // id
		authorId: { ref: "User", required: true, type: ObjectId }, // steamid
		authorSteamId: { type: String }, // steamid
		createdAt: { default: Date.now, type: Date }, // date
		deleted: { default: 0, enum: [0, 1, 2], type: Number }, // deleted
		deletedAt: { type: Date },
		deletedById: { ref: "User", type: ObjectId },
		deletedReason: { type: String }, // why staff removed it (new)
		editedAt: { type: Date }, // (new, #908)
		/** (new) `message` holds clean text, not the raw legacy import (lib/legacy-content). */
		legacyTextFixedAt: { type: Date },
		likeCount: { default: 0, min: 0, type: Number }, // COUNT(comment_likes)
		message: { default: "", type: String }, // message (markdown)
		postId: { ref: "Post", required: true, type: ObjectId }, // post_id
		/** (new) A reply: the top-level comment it sits under (one level deep). */
		replyToId: { ref: "Comment", type: ObjectId },
	},
	{ collection: "social_comments", versionKey: false }
);
commentSchema.plugin(legacyPlugin);
commentSchema.index({ postId: 1, deleted: 1, createdAt: 1 });
commentSchema.index({ authorId: 1, deleted: 1 });
/** A profile's Replies tab (#965): one player's comments, newest first. */
commentSchema.index({ authorId: 1, deleted: 1, createdAt: -1, _id: -1 });
// Staff console comment list, across all posts: newest or oldest first per
// state, most liked, recently removed.
commentSchema.index({ deleted: 1, createdAt: -1, _id: -1 });
commentSchema.index({ deleted: 1, likeCount: -1, _id: -1 });
commentSchema.index({ deletedAt: -1, _id: -1 }, removedOnly());

export const CommentModel = defineModel("Comment", commentSchema);
export type Comment = InferSchemaType<typeof commentSchema>;

/* -------------------------------------------------------------------------- */
/* CommentLike — legacy `comment_likes`.                                       */
/* -------------------------------------------------------------------------- */
const commentLikeSchema = new Schema(
	{
		...legacyField, // id
		commentId: { ref: "Comment", required: true, type: ObjectId }, // comment_id
		createdAt: { default: Date.now, type: Date }, // date
		steamId: { type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId }, // steamid
	},
	{ collection: "social_comment_likes", versionKey: false }
);
commentLikeSchema.plugin(legacyPlugin);
commentLikeSchema.index({ commentId: 1, userId: 1 }, { unique: true });
commentLikeSchema.index({ userId: 1 });

export const CommentLikeModel = defineModel("CommentLike", commentLikeSchema);
export type CommentLike = InferSchemaType<typeof commentLikeSchema>;

/* -------------------------------------------------------------------------- */
/* ProfileComment — legacy `profile_comment` (profile wall).                   */
/* -------------------------------------------------------------------------- */
const profileCommentSchema = new Schema(
	{
		...legacyField, // id
		authorId: { ref: "User", required: true, type: ObjectId }, // steamid
		authorSteamId: { type: String }, // steamid
		createdAt: { default: Date.now, type: Date }, // date
		deleted: { default: 0, enum: [0, 1, 2], type: Number }, // deleted
		deletedAt: { type: Date },
		deletedById: { ref: "User", type: ObjectId },
		deletedReason: { type: String }, // why staff removed it (new)
		/** (new) `message` holds clean text, not the raw legacy import (lib/legacy-content). */
		legacyTextFixedAt: { type: Date },
		message: { default: "", type: String }, // message (markdown)
		targetId: { ref: "User", required: true, type: ObjectId }, // target
		targetSteamId: { type: String }, // target
	},
	{ collection: "profile_comments", versionKey: false }
);
profileCommentSchema.plugin(legacyPlugin);
profileCommentSchema.index({ targetId: 1, deleted: 1, createdAt: -1, _id: -1 });
profileCommentSchema.index({ authorId: 1 });
// Staff console wall comment list, across all walls: newest or oldest first
// per state, recently removed.
profileCommentSchema.index({ deleted: 1, createdAt: -1, _id: -1 });
profileCommentSchema.index({ deletedAt: -1, _id: -1 }, removedOnly());

export const ProfileCommentModel = defineModel(
	"ProfileComment",
	profileCommentSchema
);
export type ProfileComment = InferSchemaType<typeof profileCommentSchema>;

export {
	type SocialLegacyTable,
	socialLegacyTableMap,
} from "./social-legacy-map";
