// Work package: updates (the /updates hub)
//
// One row per update in the site's whole history: Steam group announcements,
// hype's own blog posts, patch notes and events, the seasonal pages (Advent,
// Secret Santa, Return of the Legends) and, once Security lifts the hold,
// the old site's news. Rows of blog posts and events do not copy them: `ref`
// points at the record and the entry page shows the record's own content.
//
// This collection is becoming the one place for every update (#1962): the old
// patch notes and the in-game news are moved into it with their own text
// (services/updates/move.ts). Staff write new ones in one form, and `shows` and
// `game` say where and how long an update shows.
import {
	UPDATE_BODY_FORMAT,
	UPDATE_MEDIA_KINDS,
	UPDATE_REF_KINDS,
	UPDATE_SOURCE_KINDS,
	UPDATE_TYPES,
} from "@hype/contracts/updates-limits";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const updateSourceSchema = new Schema(
	{
		/** Id at the source (Steam announcement id, hype record id, page key). */
		id: { required: true, type: String },
		kind: { enum: UPDATE_SOURCE_KINDS, required: true, type: String },
		/** Absolute link to the original. */
		url: { required: true, type: String },
	},
	{ _id: false }
);

const updateMediaSchema = new Schema(
	{
		kind: { enum: UPDATE_MEDIA_KINDS, required: true, type: String },
		originalUrl: { required: true, type: String },
		/** Content hash of the bytes (the storage key is updates/<sha256>.<ext>). */
		sha256: { required: true, type: String },
		/** Site path of our copy: /api/updates/media/<sha256>.<ext>. */
		url: { required: true, type: String },
	},
	{ _id: false }
);

const updateVideoSchema = new Schema(
	{
		/** False when the host refused embedding at import. */
		canEmbed: { default: true, type: Boolean },
		/** Embed URL. */
		url: { required: true, type: String },
	},
	{ _id: false }
);

const updateRefSchema = new Schema(
	{
		id: { required: true, type: String },
		kind: { enum: UPDATE_REF_KINDS, required: true, type: String },
		path: { required: true, type: String },
		title: { required: true, type: String },
	},
	{ _id: false }
);

/** The stretch an update shows in the games (`startsAt` <= now < `endsAt`). */
const updateGameSchema = new Schema(
	{
		endsAt: { required: true, type: Date },
		startsAt: { required: true, type: Date },
		/** When the game chat told it; unset: not yet. */
		toldAt: { type: Date },
	},
	{ _id: false }
);

/** Where staff show it. Unset: on the site and in the launcher. */
const updateShowsSchema = new Schema(
	{
		discord: { type: Boolean },
		email: { type: Boolean },
		launcher: { type: Boolean },
		site: { type: Boolean },
	},
	{ _id: false }
);

const updateEntrySchema = new Schema(
	{
		/** Display name of the poster at the source (Steam byline), if any. */
		author: { default: null, type: String },
		/** Text in the site's rich text format; null when `ref` holds the text. */
		body: {
			type: new Schema(
				{
					format: { default: UPDATE_BODY_FORMAT, type: String },
					text: { required: true, type: String },
				},
				{ _id: false }
			),
		},
		cover: {
			type: new Schema(
				{ alt: { default: "", type: String }, url: String },
				{ _id: false }
			),
		},
		/** Who wrote it here (staff); unset for imported rows. */
		createdBy: { ref: "User", type: ObjectId },
		/** Original publish time (the timeline sorts on it). */
		date: { required: true, type: Date },
		/** When Discord got it; unset: not yet, or not asked for (`shows`). */
		discordAt: { type: Date },
		/** Last edit at the source, when there was one. */
		editedAt: { type: Date },
		/** When its news mail was queued for everyone; unset: not yet. */
		emailAt: { type: Date },
		/** Activity post that carries its likes and comments. */
		feedPostId: { ref: "Post", type: ObjectId },
		game: { type: updateGameSchema },
		/** Not public: a draft, or taken down by staff. */
		hidden: { type: Boolean },
		/** Where "read more" goes. */
		link: { type: String },
		major: { default: false, type: Boolean },
		media: { default: [], type: [updateMediaSchema] },
		/**
		 * When it was moved here from an older list (#1962), or written up for a
		 * day long past (#1999). Never news again.
		 */
		movedAt: { type: Date },
		/** Number of an old patch note (/patches/<number> leads here). */
		patchNumber: { type: String },
		ref: { type: updateRefSchema },
		shows: { type: updateShowsSchema },
		/** URL segment, never changes once set. */
		slug: { required: true, type: String },
		source: { required: true, type: updateSourceSchema },
		/** Staff changed it by hand: an importer leaves it alone from then on. */
		staffEditedAt: { type: Date },
		/** One line of plain text. */
		summary: { required: true, type: String },
		title: { required: true, trim: true, type: String },
		type: { enum: UPDATE_TYPES, required: true, type: String },
		/**
		 * What an AI wrote the text from (a hash of the day's release notes,
		 * #1999): it writes again only when that changed. Unset: no AI text.
		 */
		writtenFrom: { type: String },
		/** Videos found in the body, in order, with what the host allows. */
		videos: { default: [], type: [updateVideoSchema] },
		viewCount: { default: 0, min: 0, type: Number },
	},
	{ collection: "updates", timestamps: true, versionKey: false }
);
updateEntrySchema.index({ slug: 1 }, { unique: true });
// The import key: re-runs update the same row.
updateEntrySchema.index({ "source.kind": 1, "source.id": 1 }, { unique: true });
// Timeline, filters and prev/next (year = a date range).
updateEntrySchema.index({ date: -1, _id: -1 });
updateEntrySchema.index({ type: 1, date: -1, _id: -1 });
// What the games show now, and what is still to be told.
updateEntrySchema.index({ "game.endsAt": 1, "game.startsAt": 1 });
// Old patch note addresses.
updateEntrySchema.index(
	{ patchNumber: 1 },
	{ partialFilterExpression: { patchNumber: { $exists: true } }, unique: true }
);
// Hub search: whole words, the title weighs most.
updateEntrySchema.index(
	{ "body.text": "text", summary: "text", title: "text" },
	{
		default_language: "none",
		name: "updates_search",
		weights: { "body.text": 1, summary: 3, title: 10 },
	}
);

export const UpdateEntryModel = defineModel("UpdateEntry", updateEntrySchema);
export type UpdateEntryDoc = InferSchemaType<typeof updateEntrySchema>;

/**
 * When players got a GitHub release (#4588, services/updates/live-releases.ts):
 * the day's update names it on the day it went live. `_id` is its tag.
 */
const updateReleaseSchema = new Schema(
	{
		_id: { required: true, type: String },
		/** Null: published, and not on the site or the game servers yet. */
		liveAt: { default: null, type: Date },
		publishedAt: { required: true, type: Date },
	},
	{ collection: "update_releases", versionKey: false }
);
updateReleaseSchema.index({ liveAt: 1, publishedAt: 1 });

export const UpdateReleaseModel = defineModel(
	"UpdateRelease",
	updateReleaseSchema
);
