// Work package: forum
//
// Forum threads/comments/categories/tags/reactions and polls.
//
// Legacy MySQL tables: forum_category, forum_thread, forum_tag, forum_comment,
// forum_comment_likes, forum_thread_reaction, forum_thread_subscribed,
// forum_view, poll, poll_option, poll_result.
//
// Conventions:
// - every legacy `steamid` (Steam3 "[U:1:N]") becomes `userId`/`authorId`
//   (ObjectId → User); `steamId` (SteamID64 string) is denormalized on
//   threads/comments/polls for display.
// - unix INT dates become `Date`.
// - counters (`viewCount`, `commentCount`, `reactionCount`, `likeCount`,
//   `lastActivityAt`, `tagIds`) are caches maintained by the API and rebuilt by
//   the `forum-reindex` job (so the importer does not need to compute them).
import { type InferSchemaType, Schema } from "mongoose";

import { exemptLegacy, legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** forum_thread.deleted / forum_comment.deleted: 0 visible, 1 deleted by author, 2 deleted by staff. */
export const FORUM_DELETED = { admin: 2, author: 1, none: 0 } as const;
export type ForumDeletedState =
	(typeof FORUM_DELETED)[keyof typeof FORUM_DELETED];

/** Trending score deltas (legacy load_thread / thread_comment / react_thread / vote_poll / calculate_trending). */
export const FORUM_SCORE = {
	comment: 15,
	decay: 2.5,
	pollVote: 1,
	reaction: 0.1,
	view: 5,
} as const;

/** Max tags (forum categories) per thread (legacy select2 limit, now enforced server-side). */
export const FORUM_MAX_TAGS = 3;

/** Poll option bounds (legacy form: 2..10 options). */
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 10;

/** Poll durations offered by the legacy New Thread form (seconds; 0 = never expires). */
export const POLL_DURATIONS = [
	0, 60, 120, 300, 600, 900, 1800, 2700, 3600, 7200, 10_800, 14_400, 18_000,
	21_600, 43_200, 86_400, 172_800, 259_200, 345_600, 432_000, 518_400, 604_800,
	1_209_600, 1_814_400, 2_629_743, 5_259_487, 7_889_231, 10_518_975, 13_148_719,
	15_778_463, 18_408_206, 21_037_950, 23_667_694, 26_297_438, 28_927_182,
	31_556_926, 63_113_851, 94_670_777, 126_227_704, 157_784_630, 315_569_260,
] as const;

/* -------------------------------------------------------------------------- */
/* ForumCategory — legacy `forum_category` (used as thread tags).             */
/* -------------------------------------------------------------------------- */
const forumCategorySchema = new Schema(
	{
		...legacyField, // id
		color: { default: "", type: String }, // color (hex without '#')
		description: { default: "", type: String }, // description ('' → "No description.")
		icon: { default: "", type: String }, // icon (FontAwesome class; kept for reference)
		name: { required: true, trim: true, type: String }, // name
		priority: { default: 0, type: Number }, // priority (sort ASC)
	},
	{ collection: "forum_categories", timestamps: true }
);
forumCategorySchema.plugin(legacyPlugin);
forumCategorySchema.index({ priority: 1, name: 1 });

export const ForumCategoryModel = defineModel(
	"ForumCategory",
	forumCategorySchema
);
export type ForumCategory = InferSchemaType<typeof forumCategorySchema>;

/* -------------------------------------------------------------------------- */
/* Poll — legacy `poll` (attached to a thread via forum_thread.poll).         */
/* -------------------------------------------------------------------------- */
const pollSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date (poll start)
		/** Duration in seconds; 0 = never expires. Expires at createdAt + length. */
		length: { default: 0, min: 0, type: Number }, // length
		question: { required: true, trim: true, type: String }, // question
		steamId: { type: String }, // steamid (creator, SteamID64)
		threadId: { ref: "ForumThread", type: ObjectId }, // (new) back-reference
		userId: { ref: "User", type: ObjectId }, // steamid → User
	},
	{ collection: "polls", versionKey: false }
);
pollSchema.plugin(legacyPlugin);
pollSchema.index({ threadId: 1 });

export const PollModel = defineModel("Poll", pollSchema);
export type Poll = InferSchemaType<typeof pollSchema>;

/* -------------------------------------------------------------------------- */
/* PollOption — legacy `poll_option` (display order = position, then _id).    */
/* -------------------------------------------------------------------------- */
const pollOptionSchema = new Schema(
	{
		...legacyField, // id
		name: { required: true, trim: true, type: String }, // name
		pollId: { ref: "Poll", required: true, type: ObjectId }, // poll
		position: { default: 0, type: Number }, // (new) display order (legacy: id ASC)
	},
	{ collection: "poll_options", versionKey: false }
);
pollOptionSchema.plugin(legacyPlugin);
pollOptionSchema.index({ pollId: 1, position: 1, _id: 1 });

export const PollOptionModel = defineModel("PollOption", pollOptionSchema);
export type PollOption = InferSchemaType<typeof pollOptionSchema>;

/* -------------------------------------------------------------------------- */
/* PollVote — legacy `poll_result`. One vote per (poll, user) is now a unique */
/* index (legacy only checked in app code → double votes were possible).      */
/* -------------------------------------------------------------------------- */
const pollVoteSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		optionId: { ref: "PollOption", required: true, type: ObjectId }, // selected
		pollId: { ref: "Poll", required: true, type: ObjectId }, // poll
		userId: { ref: "User", required: true, type: ObjectId }, // steamid (Steam3) → User
	},
	{ collection: "poll_votes", versionKey: false }
);
pollVoteSchema.plugin(legacyPlugin);
pollVoteSchema.index({ pollId: 1, userId: 1 }, { unique: true });
pollVoteSchema.index({ pollId: 1, optionId: 1 });

export const PollVoteModel = defineModel("PollVote", pollVoteSchema);
export type PollVote = InferSchemaType<typeof pollVoteSchema>;

/* -------------------------------------------------------------------------- */
/* ForumThread — legacy `forum_thread`.                                        */
/* -------------------------------------------------------------------------- */
const forumThreadSchema = new Schema(
	{
		...legacyField, // id (old links /forum/thread/<int> resolve via legacyId)
		/** When the answer was marked, and by whom (#1238). */
		answeredAt: { type: Date },
		answeredById: { ref: "User", type: ObjectId },
		/** The reply marked as the answer (#1238); unset: not solved. */
		answerId: { ref: "ForumComment", type: ObjectId },
		/**
		 * Archived (#451): read-only, out of the main feeds, listed under the
		 * Archive tab and still found by search. Unset while active.
		 */
		archivedAt: { type: Date },
		/** Staff member who archived it; unset when the age rule did. */
		archivedById: { ref: "User", type: ObjectId },
		authorId: { ref: "User", required: true, type: ObjectId }, // steamid → User
		/** Top-level, non-deleted comments (legacy "comments" count). Cache. */
		commentCount: { default: 0, min: 0, type: Number },
		createdAt: { default: Date.now, type: Date }, // date
		deleted: { default: 0, enum: [0, 1, 2], type: Number }, // deleted
		/** When it was deleted (new; unset on rows deleted before it existed). */
		deletedAt: { type: Date },
		/** Staff member who deleted it (deleted = 2; new). */
		deletedById: { ref: "User", type: ObjectId },
		/** Why staff removed it (deleted = 2, staff console; new). */
		deletedReason: { type: String },
		editedAt: { type: Date }, // (new)
		/** Newest non-deleted comment date, falls back to createdAt. Cache. */
		lastActivityAt: { default: Date.now, type: Date },
		locked: { default: false, type: Boolean }, // locked
		message: { default: "", type: String }, // message (markdown; legacy stored mysql-escaped → unescape on import)
		/** Last staff lock/pin change (new). */
		moderatedAt: { type: Date },
		moderatedById: { ref: "User", type: ObjectId },
		pinned: { default: false, type: Boolean }, // pinned
		pollId: { ref: "Poll", type: ObjectId }, // poll (0 → unset)
		reactionCount: { default: 0, min: 0, type: Number }, // cache
		score: { default: 0, type: Number }, // score (trending; decays via calculate-trending)
		steamId: { required: true, type: String }, // steamid → SteamID64 (denormalized)
		/** Cache of ForumTag rows (max FORUM_MAX_TAGS). */
		tagIds: { default: [], type: [{ ref: "ForumCategory", type: ObjectId }] },
		title: { required: true, trim: true, type: String }, // title
		viewCount: { default: 0, min: 0, type: Number }, // cache of ForumView rows
	},
	{ collection: "forum_threads", versionKey: false }
);
forumThreadSchema.plugin(legacyPlugin);
// Legacy thread 2 has no author (empty steamid).
exemptLegacy(forumThreadSchema, {
	authorId: ["required"],
	steamId: ["required"],
});
// Feeds: new (pinned=false, createdAt), recent (lastActivityAt), trending (score), top (views)
forumThreadSchema.index({ deleted: 1, pinned: 1, createdAt: -1, _id: -1 });
// Forum + navbar search: phrase `$text` (no stemming / stop words) instead of a
// collection scan with an unanchored regex.
forumThreadSchema.index(
	{ title: "text", message: "text" },
	{
		default_language: "none",
		name: "forum_thread_search",
		weights: { message: 1, title: 5 },
	}
);
forumThreadSchema.index({ deleted: 1, lastActivityAt: -1, _id: -1 });
forumThreadSchema.index({ deleted: 1, score: -1, _id: -1 });
forumThreadSchema.index({ deleted: 1, viewCount: -1, _id: -1 });
// Staff console order "most replies".
forumThreadSchema.index({ deleted: 1, commentCount: -1, _id: -1 });
// Activity feed interleave (social threadsInWindow): createdAt range + sort.
forumThreadSchema.index({ deleted: 1, createdAt: -1, _id: -1 });
forumThreadSchema.index({ tagIds: 1, deleted: 1, createdAt: -1 });
forumThreadSchema.index({ authorId: 1, deleted: 1 });
forumThreadSchema.index({ score: 1 });
// Staff console "Locked" filter and count: only locked threads are indexed.
forumThreadSchema.index(
	{ lastActivityAt: -1 },
	{ name: "forum_thread_locked", partialFilterExpression: { locked: true } }
);
// Archive tab (#451) and the staff "Archived" filter: only archived threads.
forumThreadSchema.index(
	{ lastActivityAt: -1, _id: -1, deleted: 1 },
	{
		name: "forum_thread_archived",
		partialFilterExpression: { archivedAt: { $exists: true } },
	}
);
// Solved tab (#1238): only threads with an answer.
forumThreadSchema.index(
	{ lastActivityAt: -1, _id: -1, deleted: 1 },
	{
		name: "forum_thread_solved",
		partialFilterExpression: { answerId: { $exists: true } },
	}
);

export const ForumThreadModel = defineModel("ForumThread", forumThreadSchema);
export type ForumThread = InferSchemaType<typeof forumThreadSchema>;

/* -------------------------------------------------------------------------- */
/* ForumTag — legacy `forum_tag` (thread ↔ category, M:N, no PK).             */
/* Source of truth for tags; mirrored into ForumThread.tagIds.                */
/* -------------------------------------------------------------------------- */
const forumTagSchema = new Schema(
	{
		categoryId: { ref: "ForumCategory", required: true, type: ObjectId }, // tag
		threadId: { ref: "ForumThread", required: true, type: ObjectId }, // thread_id
	},
	{ collection: "forum_tags", versionKey: false }
);
forumTagSchema.index({ threadId: 1, categoryId: 1 }, { unique: true });
forumTagSchema.index({ categoryId: 1 });

export const ForumTagModel = defineModel("ForumTag", forumTagSchema);
export type ForumTag = InferSchemaType<typeof forumTagSchema>;

/* -------------------------------------------------------------------------- */
/* ForumComment — legacy `forum_comment`: parentId is the top-level comment,  */
/* inReplyToId the comment a reply answers at any depth (#224).               */
/* -------------------------------------------------------------------------- */
const forumCommentSchema = new Schema(
	{
		...legacyField, // id
		authorId: { ref: "User", required: true, type: ObjectId }, // steamid → User
		createdAt: { default: Date.now, type: Date }, // date
		deleted: { default: 0, enum: [0, 1, 2], type: Number }, // deleted (2 = staff, new)
		/** When it was deleted (new; unset on rows deleted before it existed). */
		deletedAt: { type: Date },
		/** Staff member who deleted it (deleted = 2; new). */
		deletedById: { ref: "User", type: ObjectId },
		/** Why staff removed it (deleted = 2, staff console; new). */
		deletedReason: { type: String },
		editedAt: { type: Date }, // (new, #908)
		/** The reply this one answers (new, #224); unset: it answers parentId. */
		inReplyToId: { ref: "ForumComment", type: ObjectId },
		likeCount: { default: 0, min: 0, type: Number }, // cache of ForumCommentLike rows
		message: { default: "", type: String }, // message (markdown)
		parentId: { ref: "ForumComment", type: ObjectId }, // reply (0 → unset = top-level)
		steamId: { required: true, type: String }, // steamid → SteamID64 (denormalized)
		threadId: { ref: "ForumThread", required: true, type: ObjectId }, // thread_id
	},
	{ collection: "forum_comments", versionKey: false }
);
forumCommentSchema.plugin(legacyPlugin);
forumCommentSchema.index({ threadId: 1, deleted: 1, createdAt: 1 });
// Comment pages: top-level comments (parentId null) in (createdAt, _id) order,
// and their count, straight from the index.
forumCommentSchema.index({
	threadId: 1,
	deleted: 1,
	parentId: 1,
	createdAt: 1,
	_id: 1,
});
// The same page in the Top order: most liked first (#1237).
forumCommentSchema.index({
	threadId: 1,
	deleted: 1,
	parentId: 1,
	likeCount: -1,
	_id: -1,
});
forumCommentSchema.index({ parentId: 1, createdAt: 1 });
forumCommentSchema.index({ authorId: 1, deleted: 1 });
// Staff console reply list: newest first per state, across all threads.
forumCommentSchema.index({ deleted: 1, createdAt: -1, _id: -1 });
// Forum search finds replies too (#1234): phrase `$text`, like the threads'.
forumCommentSchema.index(
	{ message: "text" },
	{ default_language: "none", name: "forum_comment_search" }
);

export const ForumCommentModel = defineModel(
	"ForumComment",
	forumCommentSchema
);
export type ForumComment = InferSchemaType<typeof forumCommentSchema>;

/* -------------------------------------------------------------------------- */
/* ForumCommentLike — legacy `forum_comment_likes`.                            */
/* -------------------------------------------------------------------------- */
const forumCommentLikeSchema = new Schema(
	{
		...legacyField, // id
		commentId: { ref: "ForumComment", required: true, type: ObjectId }, // comment_id
		createdAt: { default: Date.now, type: Date }, // date
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → User
	},
	{ collection: "forum_comment_likes", versionKey: false }
);
forumCommentLikeSchema.plugin(legacyPlugin);
forumCommentLikeSchema.index({ commentId: 1, userId: 1 }, { unique: true });
forumCommentLikeSchema.index({ userId: 1 });

export const ForumCommentLikeModel = defineModel(
	"ForumCommentLike",
	forumCommentLikeSchema
);
export type ForumCommentLike = InferSchemaType<typeof forumCommentLikeSchema>;

/* -------------------------------------------------------------------------- */
/* ForumReaction — legacy `forum_thread_reaction` (emote reactions).          */
/* -------------------------------------------------------------------------- */
const forumReactionSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		emoteId: { ref: "Emote", required: true, type: ObjectId }, // reaction → emote.id (chat package)
		threadId: { ref: "ForumThread", required: true, type: ObjectId }, // thread_id
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → User
	},
	{ collection: "forum_reactions", versionKey: false }
);
forumReactionSchema.plugin(legacyPlugin);
// Profile activity score: reactions given by a user.
forumReactionSchema.index({ userId: 1 });
forumReactionSchema.index(
	{ threadId: 1, emoteId: 1, userId: 1 },
	{ unique: true }
);

export const ForumReactionModel = defineModel(
	"ForumReaction",
	forumReactionSchema
);
export type ForumReaction = InferSchemaType<typeof forumReactionSchema>;

/* -------------------------------------------------------------------------- */
/* ForumSubscription — legacy `forum_thread_subscribed`.                       */
/* -------------------------------------------------------------------------- */
const forumSubscriptionSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		threadId: { ref: "ForumThread", required: true, type: ObjectId }, // thread_id
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → User
	},
	{ collection: "forum_subscriptions", versionKey: false }
);
forumSubscriptionSchema.plugin(legacyPlugin);
forumSubscriptionSchema.index({ threadId: 1, userId: 1 }, { unique: true });
forumSubscriptionSchema.index({ userId: 1, createdAt: -1 });

export const ForumSubscriptionModel = defineModel(
	"ForumSubscription",
	forumSubscriptionSchema
);
export type ForumSubscription = InferSchemaType<typeof forumSubscriptionSchema>;

/* -------------------------------------------------------------------------- */
/* ForumView — legacy `forum_view` (one row per (thread, viewer), no PK).     */
/* -------------------------------------------------------------------------- */
const forumViewSchema = new Schema(
	{
		createdAt: { default: Date.now, type: Date }, // date
		threadId: { ref: "ForumThread", required: true, type: ObjectId }, // thread_id
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → User
	},
	{ collection: "forum_views", versionKey: false }
);
forumViewSchema.index({ threadId: 1, userId: 1 }, { unique: true });

export const ForumViewModel = defineModel("ForumView", forumViewSchema);
export type ForumView = InferSchemaType<typeof forumViewSchema>;

/* -------------------------------------------------------------------------- */
/* ForumJobSlot — (new) idempotency marker for forum cron jobs: one document   */
/* per (job, time slot) so a re-run inside the same slot is a no-op.           */
/* -------------------------------------------------------------------------- */
const forumJobSlotSchema = new Schema(
	{
		createdAt: { default: Date.now, type: Date },
		key: { required: true, type: String, unique: true }, // e.g. "trending:986784"
	},
	{ collection: "forum_job_slots", versionKey: false }
);
forumJobSlotSchema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 86_400 });

export const ForumJobSlotModel = defineModel(
	"ForumJobSlot",
	forumJobSlotSchema
);
export type ForumJobSlot = InferSchemaType<typeof forumJobSlotSchema>;

export { forumLegacyTableMap } from "./forum-legacy-map";
