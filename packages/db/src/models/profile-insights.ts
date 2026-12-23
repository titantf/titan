// Work package: social. Profile insights (#924): how many people saw a
// player's posts and profile, day by day. Two collections: who came by today
// (`social_profile_viewers`, a coded reader and no account, deleted after 30
// days) and the day's totals (`profile_insight_days`, counts only, kept). The
// totals are made once a night (services/social/profile-insights/rollup.ts).
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** How long a reader's row stays, in seconds: 30 days. */
export const PROFILE_VIEWER_SECONDS = 30 * 24 * 3600;

const profileViewerSchema = new Schema(
	{
		/** ISO2 country of the request (Cloudflare); left out when unknown. */
		country: { type: String },
		createdAt: { default: Date.now, immutable: true, type: Date },
		/** UTC day of the row, "YYYY-MM-DD". */
		day: { required: true, type: String },
		/** The reader followed the player at the time. */
		follower: { default: false, type: Boolean },
		/** Where they opened the profile from (PROFILE_VIEW_SOURCES). */
		from: { type: String },
		/** Links of the profile they clicked, each once. */
		links: { default: undefined, type: [String] },
		/** When they first opened the profile that day; unset: only saw posts. */
		profileAt: { type: Date },
		/** Whose posts or profile was seen. */
		userId: { required: true, type: ObjectId },
		/** The reader as a code that changes every day, signed in or not. */
		viewer: { required: true, select: false, type: String },
	},
	{ collection: "social_profile_viewers", versionKey: false }
);
profileViewerSchema.index({ userId: 1, day: 1, viewer: 1 }, { unique: true });
/** The nightly totals of one day. */
profileViewerSchema.index({ day: 1 });
profileViewerSchema.index(
	{ createdAt: 1 },
	{ expireAfterSeconds: PROFILE_VIEWER_SECONDS }
);

export const ProfileViewerModel = defineModel(
	"ProfileViewer",
	profileViewerSchema
);
export type ProfileViewer = InferSchemaType<typeof profileViewerSchema>;

/** A count per key (a country, a source, a link). */
const countSchema = new Schema(
	{
		k: { required: true, type: String },
		n: { required: true, type: Number },
	},
	{ _id: false }
);

const profileInsightDaySchema = new Schema(
	{
		countries: { default: undefined, type: [countSchema] },
		/** UTC day, "YYYY-MM-DD". */
		day: { required: true, type: String },
		followerViewers: { default: 0, type: Number },
		/** Views in each UTC hour, 0 to 23. */
		hours: { default: undefined, type: [Number] },
		links: { default: undefined, type: [countSchema] },
		/**
		 * Follows made on this day and undone since: an unfollow deletes its
		 * row, so the day's new follows are the rows left plus these.
		 */
		lostFollows: { default: 0, type: Number },
		postViews: { default: 0, type: Number },
		profileViews: { default: 0, type: Number },
		sources: { default: undefined, type: [countSchema] },
		/** Unfollows made on this day, counted as they happen. */
		unfollows: { default: 0, type: Number },
		userId: { required: true, type: ObjectId },
		/** People who saw a post or the profile, each once. */
		viewers: { default: 0, type: Number },
	},
	{ collection: "profile_insight_days", versionKey: false }
);
profileInsightDaySchema.index({ userId: 1, day: 1 }, { unique: true });

export const ProfileInsightDayModel = defineModel(
	"ProfileInsightDay",
	profileInsightDaySchema
);
export type ProfileInsightDay = InferSchemaType<typeof profileInsightDaySchema>;

/** How far the nightly totals have come: one row, the last finished day. */
const profileInsightCursorSchema = new Schema(
	{
		_id: { required: true, type: String },
		day: { required: true, type: String },
		updatedAt: { default: Date.now, type: Date },
	},
	{ collection: "profile_insight_cursors", versionKey: false }
);

export const ProfileInsightCursorModel = defineModel(
	"ProfileInsightCursor",
	profileInsightCursorSchema
);
