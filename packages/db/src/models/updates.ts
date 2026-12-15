// Work package: updates (the /updates hub)
//
// One row per update in the site's whole history: Steam group announcements,
// hype's own blog posts, patch notes and events, the seasonal pages (Advent,
// Secret Santa, Return of the Legends) and, once Security lifts the hold,
// the old site's news. Rows from hype records do not copy them: `ref` points
// at the record and the entry page shows the record's own content.
import {
	UPDATE_BODY_FORMAT,
	UPDATE_MEDIA_KINDS,
	UPDATE_REF_KINDS,
	UPDATE_SOURCE_KINDS,
	UPDATE_TYPES,
} from "@hype/contracts/updates-limits";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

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

const updateEntrySchema = new Schema(
	{
		/** Display name of the poster at the source (Steam byline), if any. */
		author: { default: null, type: String },
		/** Source text in the site's rich text format; null when `ref` is set. */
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
		/** Original publish time (the timeline sorts on it). */
		date: { required: true, type: Date },
		/** Last edit at the source, when there was one. */
		editedAt: { type: Date },
		major: { default: false, type: Boolean },
		media: { default: [], type: [updateMediaSchema] },
		ref: { type: updateRefSchema },
		/** URL segment, never changes once set. */
		slug: { required: true, type: String },
		source: { required: true, type: updateSourceSchema },
		/** One line of plain text. */
		summary: { required: true, type: String },
		title: { required: true, trim: true, type: String },
		type: { enum: UPDATE_TYPES, required: true, type: String },
		/** Videos found in the body, in order, with what the host allows. */
		videos: { default: [], type: [updateVideoSchema] },
	},
	{ collection: "updates", timestamps: true, versionKey: false }
);
updateEntrySchema.index({ slug: 1 }, { unique: true });
// The import key: re-runs update the same row.
updateEntrySchema.index({ "source.kind": 1, "source.id": 1 }, { unique: true });
// Timeline, filters and prev/next (year = a date range).
updateEntrySchema.index({ date: -1, _id: -1 });
updateEntrySchema.index({ type: 1, date: -1, _id: -1 });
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
