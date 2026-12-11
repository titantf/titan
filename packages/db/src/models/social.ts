// Work package: social
//
// Activity feed (posts, comments, likes, subscriptions), blog, patch notes and
// profile wall comments. Legacy tables: blog, blog_view, comment,
// comment_likes, patch, patch_view, post, post_likes, post_subscribed,
// profile_comment.
//
// Conventions: every legacy Steam3 `steamid` column becomes an ObjectId ref to
// `User` plus a denormalised SteamID64 string (`*SteamId`) for display/lookup.
// Legacy unix timestamps become `Date`s. Like/comment counters are
// denormalised on the parent and maintained transactionally by the social
// services (legacy computed them with COUNT(*) subqueries).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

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
	"news", // (new) a news bot's post: `botId` set, no author, item in `payload` (./news.ts)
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
		kind: { default: "user", enum: POST_KINDS, type: String }, // type
		/** (new) `message` holds clean text, not the raw legacy import (lib/legacy-content). */
		legacyTextFixedAt: { type: Date },
		likeCount: { default: 0, min: 0, type: Number }, // COUNT(post_likes)
		/** Set by the temperature-of-love job once this post's likes were rewarded. */
		loveRewardedAt: { type: Date },
		/** Markdown for user posts; raw legacy payload for system posts. */
		message: { default: "", type: String }, // message
		/** Structured payload for system posts (parsed legacy message or set by the emitting package). */
		payload: { type: Mixed },
		/** Referenced document for system posts, e.g. ("BlogPost", id). */
		refId: { type: String },
		refType: { type: String },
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

export const PostModel = defineModel("Post", postSchema);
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
/* BlogPost — legacy `blog`.                                                   */
/* -------------------------------------------------------------------------- */
const blogPostSchema = new Schema(
	{
		...legacyField, // id
		authorId: { ref: "User", type: ObjectId }, // steamid
		authorSteamId: { type: String }, // steamid
		banner: { default: "", type: String }, // banner (image URL)
		content: { default: "", type: String }, // content (markdown)
		createdAt: { default: Date.now, type: Date },
		/** Feed post (kind "blog") that carries the likes — legacy post type 9 with message = blog id. */
		feedPostId: { ref: "Post", type: ObjectId },
		patchId: { ref: "Patch", type: ObjectId }, // patch_id (0 = none)
		pinned: { default: false, type: Boolean }, // pinned (home news)
		/** Publish date; reset when a draft is first published. */
		publishedAt: { default: Date.now, type: Date }, // date
		title: { default: "", type: String }, // title
		updatedAt: { default: Date.now, type: Date },
		viewCount: { default: 0, min: 0, type: Number }, // COUNT(blog_view)
		visible: { default: false, type: Boolean }, // visible
		/** (new) Discord announcement claimed/sent (first publish only). */
		announcedAt: { type: Date },
	},
	{ collection: "blog_posts", versionKey: false }
);
blogPostSchema.plugin(legacyPlugin);
blogPostSchema.index({ visible: 1, publishedAt: -1 });
blogPostSchema.index({ visible: 1, pinned: 1, publishedAt: -1 });
// Staff news manager (drafts and published together, so no `visible` prefix):
// by date, by views, and by title A to Z without regard to case (the query
// passes the same collation; see services/social/staff-news.ts).
blogPostSchema.index({ publishedAt: -1, _id: -1 });
blogPostSchema.index({ viewCount: -1, _id: -1 });
blogPostSchema.index(
	{ title: 1, _id: 1 },
	{ collation: { locale: "en", strength: 2 }, name: "title_ci_1__id_1" }
);

export const BlogPostModel = defineModel("BlogPost", blogPostSchema);
export type BlogPost = InferSchemaType<typeof blogPostSchema>;

/* -------------------------------------------------------------------------- */
/* BlogView — legacy `blog_view` (one row per viewer).                         */
/* -------------------------------------------------------------------------- */
const blogViewSchema = new Schema(
	{
		blogId: { ref: "BlogPost", required: true, type: ObjectId }, // blog_id
		createdAt: { default: Date.now, type: Date }, // date
		steamId: { type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId }, // steamid
	},
	{ collection: "blog_views", versionKey: false }
);
blogViewSchema.index({ blogId: 1, userId: 1 }, { unique: true });

export const BlogViewModel = defineModel("BlogView", blogViewSchema);
export type BlogView = InferSchemaType<typeof blogViewSchema>;

/* -------------------------------------------------------------------------- */
/* Patch — legacy `patch` (patch notes).                                       */
/* -------------------------------------------------------------------------- */
const patchSchema = new Schema(
	{
		...legacyField, // id
		authorId: { ref: "User", type: ObjectId }, // steamid
		authorSteamId: { type: String }, // steamid
		banner: { default: "", type: String }, // banner
		blogId: { ref: "BlogPost", type: ObjectId }, // blog_id (0 = none)
		content: { default: "", type: String }, // content (markdown; legacy double-escaped → unescaped on import)
		createdAt: { default: Date.now, type: Date },
		/** Feed post (kind "patch") carrying the likes — legacy post type 10. */
		feedPostId: { ref: "Post", type: ObjectId },
		/** Version string used in the URL (/patches/<number>), e.g. "2.5". */
		number: { required: true, trim: true, type: String }, // number
		pinned: { default: false, type: Boolean }, // pinned
		publishedAt: { default: Date.now, type: Date }, // date (reset on first publish)
		title: { default: "", type: String }, // title
		updatedAt: { default: Date.now, type: Date },
		viewCount: { default: 0, min: 0, type: Number }, // COUNT(patch_view)
		visible: { default: false, type: Boolean }, // visible
		/** (new) Discord announcement claimed/sent (first publish only). */
		announcedAt: { type: Date },
	},
	{ collection: "patches", versionKey: false }
);
patchSchema.plugin(legacyPlugin);
patchSchema.index({ number: 1 }, { unique: true });
patchSchema.index({ visible: 1, publishedAt: -1 });
patchSchema.index({ visible: 1, pinned: 1, publishedAt: -1 });
// Staff news manager (see the blog indexes above), plus the version order:
// numbers compared as numbers, so "2.10" sorts above "2.9".
patchSchema.index({ publishedAt: -1, _id: -1 });
patchSchema.index({ viewCount: -1, _id: -1 });
patchSchema.index(
	{ title: 1, _id: 1 },
	{ collation: { locale: "en", strength: 2 }, name: "title_ci_1__id_1" }
);
patchSchema.index(
	{ number: -1, _id: -1 },
	{
		collation: { locale: "en", numericOrdering: true },
		name: "number_numeric_-1__id_-1",
	}
);

export const PatchModel = defineModel("Patch", patchSchema);
export type Patch = InferSchemaType<typeof patchSchema>;

/* -------------------------------------------------------------------------- */
/* PatchView — legacy `patch_view` (unique per (patch, viewer)).               */
/* -------------------------------------------------------------------------- */
const patchViewSchema = new Schema(
	{
		createdAt: { default: Date.now, type: Date }, // date
		patchId: { ref: "Patch", required: true, type: ObjectId }, // patch_id
		steamId: { type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId }, // steamid
	},
	{ collection: "patch_views", versionKey: false }
);
patchViewSchema.index({ patchId: 1, userId: 1 }, { unique: true });

export const PatchViewModel = defineModel("PatchView", patchViewSchema);
export type PatchView = InferSchemaType<typeof patchViewSchema>;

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
