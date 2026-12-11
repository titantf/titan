// Work package: social (news bots)
//
// News bots post headlines from one outside RSS or Atom feed to the Activity
// feed. A bot is its own record, never a User: it has no wallet, no profile
// and no session, so nothing can pay it. Its posts are `Post`s of kind
// "news" with `botId` set and no `authorId` (see ./social.ts).
import {
	FEED_ACTIONS,
	NEWS_DAILY_CAP_MAX,
	NEWS_DAILY_CAP_MIN,
	NEWS_DEFAULT_DAILY_CAP,
	NEWS_DEFAULT_INTERVAL,
} from "@hype/contracts/news-limits";
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* NewsBot: the account that posts. Outlives its feed ("ended").              */
/* -------------------------------------------------------------------------- */
const newsBotSchema = new Schema(
	{
		/** The source's own description, plain text (filled by the first good check). */
		about: { default: "", type: String },
		/** Set when staff deleted the feed but kept the posts. */
		endedAt: { type: Date },
		name: { required: true, trim: true, type: String },
		/** Site path of a stored picture (`/api/social/news/media/<id>`), or null. */
		picture: { default: null, type: String },
		/** Profile address segment: /bots/<slug>. Never changes after creation. */
		slug: { required: true, type: String },
		/** The source's own site (http(s)), for "Posts from example.com". */
		siteUrl: { default: "", type: String },
	},
	{ collection: "news_bots", timestamps: true, versionKey: false }
);
newsBotSchema.index({ slug: 1 }, { unique: true });

export const NewsBotModel = defineModel("NewsBot", newsBotSchema);
export type NewsBot = InferSchemaType<typeof newsBotSchema>;

/* -------------------------------------------------------------------------- */
/* NewsFeed: where a bot reads and how often. Deleted with "delete feed".     */
/* -------------------------------------------------------------------------- */
const newsFeedSchema = new Schema(
	{
		botId: { ref: "NewsBot", required: true, type: ObjectId },
		/** Most posts per UTC day. */
		dailyCap: {
			default: NEWS_DEFAULT_DAILY_CAP,
			max: NEWS_DAILY_CAP_MAX,
			min: NEWS_DAILY_CAP_MIN,
			type: Number,
		},
		/** UTC day ("YYYY-MM-DD") the two counters below belong to. */
		day: { default: "", type: String },
		/** Last `ETag` of the source, sent back as `If-None-Match`. */
		etag: { default: null, type: String },
		/** Checks that failed in a row; drives the backoff. */
		failures: { default: 0, min: 0, type: Number },
		intervalMinutes: { default: NEWS_DEFAULT_INTERVAL, min: 15, type: Number },
		/** Plain-words reason of the last failed check, null after a good one. */
		lastError: { default: null, type: String },
		lastFetchedAt: { type: Date },
		/** Last `Last-Modified` of the source, sent back as `If-Modified-Since`. */
		lastModified: { default: null, type: String },
		lastNewItemAt: { type: Date },
		lastSuccessAt: { type: Date },
		/** A check holds the feed until then, so two runs never fetch it at once. */
		leaseUntil: { type: Date },
		/** When the next check is due. */
		nextFetchAt: { default: Date.now, type: Date },
		paused: { default: false, type: Boolean },
		postsToday: { default: 0, min: 0, type: Number },
		/**
		 * Set by the first good check of this address: what the feed held then
		 * was marked seen, not posted ("a new feed posts nothing old").
		 */
		primedAt: { type: Date },
		skippedToday: { default: 0, min: 0, type: Number },
		url: { required: true, trim: true, type: String },
	},
	{ collection: "news_feeds", timestamps: true, versionKey: false }
);
newsFeedSchema.index({ botId: 1 }, { unique: true });
newsFeedSchema.index({ paused: 1, nextFetchAt: 1 });

export const NewsFeedModel = defineModel("NewsFeed", newsFeedSchema);
export type NewsFeed = InferSchemaType<typeof newsFeedSchema>;

/* -------------------------------------------------------------------------- */
/* NewsSeen: item keys a bot has handled (posted or skipped). Dedupe guard.   */
/* -------------------------------------------------------------------------- */
/** Seen keys are forgotten after a year; older items are skipped as stale anyway. */
export const NEWS_SEEN_TTL_SECONDS = 365 * 86_400;

const newsSeenSchema = new Schema(
	{
		botId: { ref: "NewsBot", required: true, type: ObjectId },
		createdAt: { default: Date.now, type: Date },
		/** "g:<sha256 of the item id>" or "l:<sha256 of the normalised link>". */
		key: { required: true, type: String },
	},
	{ collection: "news_seen", versionKey: false }
);
newsSeenSchema.index({ botId: 1, key: 1 }, { unique: true });
newsSeenSchema.index(
	{ createdAt: 1 },
	{ expireAfterSeconds: NEWS_SEEN_TTL_SECONDS }
);

export const NewsSeenModel = defineModel("NewsSeen", newsSeenSchema);
export type NewsSeen = InferSchemaType<typeof newsSeenSchema>;

/* -------------------------------------------------------------------------- */
/* NewsPrefs: one player's news choices (hide all, muted bots).               */
/* -------------------------------------------------------------------------- */
const newsPrefsSchema = new Schema(
	{
		hideAll: { default: false, type: Boolean },
		mutedBotIds: { default: [], type: [{ ref: "NewsBot", type: ObjectId }] },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "news_prefs", timestamps: true, versionKey: false }
);
newsPrefsSchema.index({ userId: 1 }, { unique: true });

export const NewsPrefsModel = defineModel("NewsPrefs", newsPrefsSchema);
export type NewsPrefs = InferSchemaType<typeof newsPrefsSchema>;

/* -------------------------------------------------------------------------- */
/* NewsMedia: bot pictures kept on the site (never hotlinked).                */
/* -------------------------------------------------------------------------- */
const newsMediaSchema = new Schema(
	{
		/** The bot that uses it; unset while it waits to be saved with a feed. */
		botId: { ref: "NewsBot", type: ObjectId },
		bytes: { required: true, type: Number },
		contentType: { required: true, type: String },
		createdAt: { default: Date.now, type: Date },
		data: { required: true, type: Buffer },
		/** Unused uploads and replaced pictures are removed at this time (TTL). */
		expiresAt: { type: Date },
		sha256: { required: true, type: String },
	},
	{ collection: "news_media", versionKey: false }
);
newsMediaSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const NewsMediaModel = defineModel("NewsMedia", newsMediaSchema);
export type NewsMedia = InferSchemaType<typeof newsMediaSchema>;

/* -------------------------------------------------------------------------- */
/* NewsFeedLog: the "Recent changes" lines of the admin page.                 */
/* -------------------------------------------------------------------------- */

const newsFeedLogSchema = new Schema(
	{
		action: { enum: FEED_ACTIONS, required: true, type: String },
		actorId: { ref: "User", required: true, type: ObjectId },
		actorName: { default: "", type: String },
		botId: { ref: "NewsBot", type: ObjectId },
		createdAt: { default: Date.now, type: Date },
		detail: { default: "", type: String },
		feedName: { default: "", type: String },
	},
	{ collection: "news_feed_logs", versionKey: false }
);
newsFeedLogSchema.index({ createdAt: -1, _id: -1 });

export const NewsFeedLogModel = defineModel("NewsFeedLog", newsFeedLogSchema);
export type NewsFeedLog = InferSchemaType<typeof newsFeedLogSchema>;
